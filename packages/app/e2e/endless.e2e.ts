/**
 * Tests documents that make LaTeX run forever, with the real compiler. The settings file of each
 * test has a short time limit, which also makes "Still compiling" appear earlier.
 */

import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
/** A command that uses itself. */
const ENDLESS = '\\def\\x{\\x}\\x';

let driver: AppDriver;

/** Reads the file that tells the MCP server about the project. */
const readConnection = (app: AppDriver): unknown =>
  JSON.parse(fs.readFileSync(app.connectionFile, 'utf8'));

/** Starts the app with a time limit, and compiles one second after the last keystroke. */
async function start(files: Record<string, string>, limitSeconds: number): Promise<AppDriver> {
  driver = await AppDriver.launch(files, (project) => ({
    lastFolder: project,
    compileDelayMs: 1000,
    compileLimitMs: limitSeconds * 1000,
  }));
  return driver;
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

it('saves during an endless compile, and does not wait for it when another file opens', async () => {
  const app = await start({ 'main.tex': doc('Hello.'), 'other.tex': doc('Other.') }, 120);
  await app.compiled();
  await app.typeAfter('Hello', ` ${ENDLESS}`);
  await app.status(/Compiling/);
  await app.page.keyboard.type(' First.');
  await expect.poll(() => app.read('main.tex'), { timeout: 5000 }).toContain('First.');
  await app.page.keyboard.type(' Second.');
  await app.page.keyboard.press('Control+s');
  await expect.poll(() => app.read('main.tex'), { timeout: 900 }).toContain('Second.');
  await app.status(/Compiling/);

  const opened = Date.now();
  await app.open('other.tex');
  await app.status(/Compiled/);
  expect(Date.now() - opened).toBeLessThan(10_000);
  await app.see('No problems found.');
});

it('has a button to stop, names the file, and compiles again after the next edit', async () => {
  const app = await start({ 'main.tex': doc('Hello.\n\\input{part}'), 'part.tex': 'Part.\n' }, 24);
  await app.compiled();
  const ink = await app.pdfInk();
  app.write('part.tex', `Part.\n${ENDLESS}\n`);
  await app.status(/Still compiling/);
  await app.click('Stop');
  await app.status(/Stopped after/);
  await app.see('You stopped the compile');
  await app.see('Stopped - showing last good version');
  await app.see(/LaTeX was reading/);
  expect(await app.pdfInk()).toBe(ink);

  // The problem leads to the included file. The same text does not start to run again.
  await app.page.getByRole('button', { name: /You stopped the compile/ }).click();
  await app.page.locator('header', { hasText: 'part.tex' }).waitFor();
  await app.page.waitForTimeout(1500);
  await app.status(/Stopped after/);
  await app.see('You stopped the compile');

  await app.page.locator('.cm-line', { hasText: '\\def' }).click({ clickCount: 3 });
  await app.page.keyboard.type('Correct again.');
  await app.status(/Compiled/);
  await app.see('No problems found.');
  // The new page is drawn a moment later.
  await expect.poll(() => app.pdfInk(), { timeout: 10_000 }).toBeGreaterThan(ink);
});

it('stops by itself after the limit, which the settings can change', async () => {
  const app = await start({ 'main.tex': doc(ENDLESS) }, 5);
  await app.status(/Stopped after 5/);
  await app.see('Reda stopped the compile after 5 seconds');
  await app.see('No PDF yet. The compile was stopped before it was ready.');

  await app.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await app.page.getByLabel('Stop a compile after').selectOption('10 minutes');
  await expect.poll(() => app.settings()['compileLimitMs']).toBe(600_000);
  // An assistant's compiles get the same limit.
  await expect.poll(() => readConnection(app)).toMatchObject({ compileLimitMs: 600_000 });
});

it('stops an endless compile for a corrected text', async () => {
  const app = await start({ 'main.tex': doc(ENDLESS) }, 60);
  await app.status(/Compiling/);
  await app.page.locator('.cm-line', { hasText: '\\def' }).click({ clickCount: 3 });
  await app.page.keyboard.type('Correct.');
  await app.status(/Compiled/);
  await app.see('No problems found.');
  expect(await app.pdfInk()).toBeGreaterThan(0);
});
