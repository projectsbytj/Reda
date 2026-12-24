/**
 * Tests that the user can decide about each change by an AI assistant. The changes are made
 * with the same functions as in the MCP server; app.e2e.ts tests the connection itself.
 */

import { afterEach, expect, it, vi } from 'vitest';
import { createFile, replaceText, ReviewStore } from '@reda/core';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\begin{document}
The first line is short.

The second line is \textbf{bold} here.

\begin{equation}
  a = b
\end{equation}

The last line ends.
\input{part}
\end{document}
`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Edits a file as an assistant does. */
async function edit(file: string, oldText: string, newText: string): Promise<void> {
  const store = new ReviewStore(driver.project);
  await replaceText(driver.project, file, oldText, newText, (text, change) =>
    store.addEdit(file, text, change),
  );
}

const bar = () => driver.page.getByRole('region', { name: 'Changes by the assistant' });
const press = (name: string) =>
  driver.page.locator('.review-actions').getByRole('button', { name }).click();
const waitForFile = (file: string, text: string) =>
  vi.waitFor(() => expect(driver.read(file)).toContain(text), 8000);

it('shows each change in both views, and keeps or undoes it', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT, 'part.tex': 'A part.\n' });
  const { page } = driver;
  await driver.compiled();
  await driver.view('Visual');
  await edit('main.tex', 'first line is short', 'first line is very long');
  await edit('main.tex', '\\textbf{bold} here', 'plain here');
  await edit('main.tex', 'a = b', 'a = c');
  await edit('part.tex', 'A part', 'One part');
  await bar().getByText('The assistant made 4 changes in 2 files.').waitFor();
  expect(await page.locator('.review-added').count()).toBe(0);

  await bar().getByRole('button', { name: 'Review' }).click();
  await bar().getByText('Change 1 of 4').waitFor();
  expect(await page.locator('.review-added').first().textContent()).toBe('very long');
  expect(await page.locator('.review-removed').allTextContents()).toEqual([
    'short',
    'bold',
    expect.stringContaining('b'),
  ]);
  await page.locator('.review-removed .v-bold', { hasText: 'bold' }).waitFor();
  await page.locator('.review-note').waitFor();

  await press('Undo');
  await bar().getByText('Change 1 of 3').waitFor();
  await waitForFile('main.tex', 'first line is short.');
  // Ctrl+Z takes the decision back, with its marks.
  await page.locator('.cm-line', { hasText: 'The first' }).click();
  await page.keyboard.press('Control+z');
  await bar().getByText('of 4').waitFor();
  expect(await driver.editorText()).toContain('very long');

  // Typing in a change keeps it, and typing elsewhere moves the marks.
  await driver.typeAfter('The last line', ' now');
  await bar().getByText('of 4').waitFor();
  await page.locator('.review-added', { hasText: 'very long' }).click();
  await page.keyboard.type('X');
  await bar().getByText('of 3').waitFor();

  // The next changes, with the last one in the other file.
  await driver.view('Code');
  await bar().getByRole('button', { name: 'Next change' }).click();
  await page.locator('.review-current', { hasText: /plain|c/ }).waitFor();
  await press('Keep');
  await bar().getByText('of 2').waitFor();
  await bar().getByRole('button', { name: 'Undo all' }).click();
  await bar().waitFor({ state: 'detached' });
  await waitForFile('part.tex', 'A part.');
  await driver.see('No problems found.');
  expect(await new ReviewStore(driver.project).list()).toEqual([]);
});

it('does not lose a decision while the changes are read again', async () => {
  driver = await AppDriver.start({
    'main.tex': TEXT,
    'part.tex': 'One part.\n\nA second paragraph.\n',
  });
  const { page } = driver;
  await driver.compiled();
  await edit('main.tex', 'short', 'long');
  await edit('main.tex', 'bold', 'heavy');
  await edit('main.tex', 'ends', 'stops');
  await bar().getByText('3 changes in 1 file').waitFor();
  await bar().getByRole('button', { name: 'Review' }).click();
  await bar().getByText('Change 1 of 3').waitFor();

  // The assistant changes something else between pressing and releasing the mouse button.
  await page.locator('.review-actions').getByRole('button', { name: 'Keep' }).hover();
  await page.mouse.down();
  await edit('part.tex', 'One', 'Some');
  await bar().getByText('Change 1 of 4').waitFor();
  await page.mouse.up();
  await bar().getByText('Change 1 of 3').waitFor({ timeout: 5000 });

  // The list was read before the decision, but arrives after it.
  await driver.app.evaluate(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => Promise<unknown>;
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, Handler>;
    };
    const read = handlers.get('review:read')!;
    const held = { isWaiting: false, release: () => {} };
    Object.assign(globalThis, { heldRead: held });
    handlers.set('review:read', async (...args) => {
      const list = await read(...args);
      handlers.set('review:read', read);
      await new Promise<void>((resolve) => {
        Object.assign(held, { isWaiting: true, release: resolve });
      });
      return list;
    });
  });
  type Held = { heldRead: { isWaiting: boolean; release: () => void } };
  const isWaiting = () =>
    driver.app.evaluate(() => (globalThis as unknown as Held).heldRead.isWaiting);
  const release = () =>
    driver.app.evaluate(() => (globalThis as unknown as Held).heldRead.release());
  await edit('part.tex', 'second', 'third');
  await vi.waitFor(async () => expect(await isWaiting()).toBe(true), 8000);
  await press('Keep');
  await bar().getByText('Change 1 of 2').waitFor();
  await release();
  // One change here and two in the other file.
  await bar().getByText('of 3').waitFor({ timeout: 5000 });
  const left = await new ReviewStore(driver.project).list();
  expect(left.map(({ changes }) => changes.length).sort()).toEqual([1, 2]);
});

it('treats a new file as one change, and can be turned off', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT, 'part.tex': 'A part.\n' });
  const { page } = driver;
  await driver.compiled();
  // The test must not fill the real recycle bin.
  await driver.replaceRecycleBin();
  for (const name of ['one.tex', 'two.tex']) {
    await createFile(driver.project, name, 'New.\n');
    await new ReviewStore(driver.project).addFile(name);
  }
  await page.getByTitle('two.tex').waitFor();
  await bar().getByText('2 changes in 2 files').waitFor();
  await bar().getByRole('button', { name: 'Review' }).click();
  await bar().getByText('one.tex is a new file').waitFor();
  await bar().getByRole('button', { name: 'Keep file' }).click();
  await bar().getByText('two.tex is a new file').waitFor();
  await bar().getByRole('button', { name: 'Delete file' }).click();
  await bar().waitFor({ state: 'detached' });
  await page.getByTitle('two.tex').waitFor({ state: 'detached' });
  await page.getByTitle('one.tex').waitFor();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Let me keep or undo each change by the assistant').uncheck();
  await page.keyboard.press('Escape');
  await edit('one.tex', 'New', 'Newer');
  await vi.waitFor(
    async () => expect(await new ReviewStore(driver.project).list()).toEqual([]),
    8000,
  );
  expect(await bar().count()).toBe(0);
});
