/**
 * Tests the version history in the real app: saving, comparing and restoring.
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

async function start(files: Record<string, string>): Promise<AppDriver> {
  driver = await AppDriver.start(files);
  return driver;
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Names of the versions on the page, the newest first. */
const versions = (app: AppDriver) =>
  app.page.getByRole('navigation', { name: 'Versions' }).locator('li button').allInnerTexts();

/** Waits until the list starts with these versions. */
const listed = (app: AppDriver, ...names: string[]) =>
  vi.waitFor(async () => {
    const shown = await versions(app);
    expect(shown.map((text) => text.replace(/^[\d:.]+\s*([AP]M)?\s*/, ''))).toEqual(names);
  }, 10_000);

/** Saves a version from the open history page. */
async function saveVersion(app: AppDriver, name: string): Promise<void> {
  await app.page.getByLabel('Name of the version').fill(name);
  await app.page.keyboard.press('Enter');
  await app.see('The version is saved.');
}

describe('version history', () => {
  it('marks the changed words and brings a whole version back', async () => {
    const app = await start({ 'main.tex': doc('The beam is stiff.') });
    await app.click('History');
    await listed(app, 'Automatic');
    await saveVersion(app, 'Sent to professor');
    await listed(app, 'Sent to professor', 'Automatic');
    await app.see('Nothing has changed since this version.');

    await app.page.keyboard.press('Escape');
    // Not saved yet when the history opens, so opening it must save.
    await app.typeAfter('The beam', ' It is also heavy.');
    await app.page.keyboard.press('Control+Shift+H');
    await app.page.locator('ins', { hasText: 'It is also heavy.' }).waitFor();
    expect(await app.page.locator('[role=region] del').allInnerTexts()).toEqual(['removed']);

    await app.click('Restore this version');
    await app.see('Nothing has changed since this version.');
    await listed(
      app,
      'Restored "Sent to professor"',
      'Before restoring',
      'Sent to professor',
      'Automatic',
    );
    expect(app.read('main.tex')).toBe(doc('The beam is stiff.'));

    // Restoring can be undone, from the list and with the keyboard.
    await app.page.keyboard.press('Escape');
    expect(await app.editorText()).not.toContain('heavy');
    await app.page.keyboard.press('Control+z');
    expect(await app.editorText()).toContain('It is also heavy.');
    expect(await app.saved()).toContain('It is also heavy.');
  });

  it('brings back one passage, and one deleted file', async () => {
    const app = await start({
      'main.tex': doc('First.\n\nSecond.'),
      'notes.tex': 'Notes.\n',
    });
    await app.click('History');
    await listed(app, 'Automatic');
    app.write('main.tex', doc('First!\n\nSecond!'));
    app.delete('notes.tex');
    // The page follows changes by other programs.
    const page = app.page.getByRole('region', { name: 'Version history' });
    await page.getByText('Line 5').waitFor();
    await page.getByRole('button', { name: 'Restore', exact: true }).nth(1).click();
    await vi.waitFor(() => expect(app.read('main.tex')).toBe(doc('First!\n\nSecond.')), 10_000);
    await page.getByRole('button', { name: 'Bring this file back' }).click();
    await vi.waitFor(() => expect(app.read('notes.tex')).toBe('Notes.\n'), 10_000);
    await page.getByText('Line 3').waitFor();
    await app.click('Close the history');
    await vi.waitFor(async () => expect(await app.editorText()).toContain('First!'), 10_000);
    expect(await app.editorText()).toContain('Second.');
  });

  it('saves a last version when the window closes', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    await app.typeAfter('Hello', ' Last words.');
    await app.close();
    const gitdir = path.join(app.folder, 'project/.reda/history');
    const git = (...args: string[]) =>
      execFileSync('git', [`--git-dir=${gitdir}`, ...args], { encoding: 'utf8' });
    expect(git('log', '--format=%s').trim().split('\n')).toEqual(['Automatic', 'Automatic']);
    expect(git('show', 'main:main.tex')).toContain('Last words.');
  });
});
