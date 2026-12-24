/**
 * Tests the version history in the real app: saving, comparing, restoring, branches
 * and merging them.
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
  app.page
    .getByRole('navigation', { name: 'Versions' })
    .locator('li button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('title')));

/** The version with a name in the tree, and the labels of the branches that end there. */
const point = (app: AppDriver, name: string) =>
  app.page.getByRole('navigation', { name: 'Versions' }).locator(`li button[title="${name}"]`);

/** Waits until the list starts with these versions. */
const listed = (app: AppDriver, ...names: string[]) =>
  vi.waitFor(async () => {
    expect(await versions(app)).toEqual(names);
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
    await listed(app, 'Before restoring', 'Sent to professor', 'Automatic');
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

  it('shows branches as a tree and goes from one to another', async () => {
    const app = await start({ 'main.tex': doc('One.') });
    const page = app.page.getByRole('region', { name: 'Version history' });
    await app.click('History');
    await listed(app, 'Automatic');
    await saveVersion(app, 'First');
    await app.page.keyboard.press('Escape');
    await app.typeAfter('One', ' long');
    await app.click('History');
    await saveVersion(app, 'Long');
    await point(app, 'Long').getByText('Main').waitFor();

    // Going back and writing on makes a branch beside the newer version.
    await point(app, 'First').click();
    await app.click('Restore this version');
    await app.see('You are on the branch Branch 2 now.');
    await point(app, 'First').getByText('Branch 2').waitFor();
    await app.page.keyboard.press('Escape');
    await app.typeAfter('One', ' short');
    await app.click('History');
    await saveVersion(app, 'Short');
    expect((await versions(app)).sort()).toEqual(['Automatic', 'First', 'Long', 'Short']);
    const places = await page
      .locator('nav > div > svg > circle')
      .evaluateAll((points) => new Set(points.map((point) => point.getAttribute('cx'))).size);
    expect(places).toBe(2);

    await app.click('Rename Branch 2');
    await app.page.getByLabel('New name of the branch').fill('For the talk');
    await app.page.keyboard.press('Enter');
    await point(app, 'Short').getByText('For the talk').waitFor();

    await point(app, 'Long').click();
    await app.click('Go to Main');
    await app.see('You are on the branch Main now.');
    expect(app.read('main.tex')).toContain('One. long');

    // A branch with a name, from the text as it is now.
    await app.click('New branch from here');
    await app.page.getByLabel('Name of the new branch').fill('Another try');
    await app.page.keyboard.press('Enter');
    await app.see('You are on the branch Another try now.');
    expect(app.read('main.tex')).toContain('One. long');
    // Escape in the form closes only the form.
    await app.click('New branch from here');
    await app.page.keyboard.press('Escape');
    await page.getByText('You are on the branch Another try', { exact: false }).first().waitFor();
    await app.page.keyboard.press('Escape');
    await page.waitFor({ state: 'detached' });
    expect(await app.editorText()).toContain('One. long');
  });

  it('merges a branch and asks about a passage that both have changed', async () => {
    const app = await start({ 'main.tex': doc('We used steel.\n\nThe end.') });
    const page = app.page.getByRole('region', { name: 'Version history' });
    const branch = async (name: string) => {
      await app.click('New branch from here');
      await app.page.getByLabel('Name of the new branch').fill(name);
      await app.page.keyboard.press('Enter');
      await app.see(`You are on the branch ${name} now.`);
    };
    /** Changes the document like another program, and saves a version. */
    const change = async (body: string, name: string) => {
      app.write('main.tex', doc(body));
      await saveVersion(app, name);
    };
    await app.click('History');
    await saveVersion(app, 'Start');
    await branch('Talk');
    await change('We used wood.\n\nThe end of the talk.', 'For the talk');
    await point(app, 'Start').click();
    await app.click('Go to Main');
    await app.see('You are on the branch Main now.');
    await change('We used iron.\n\nThe end.', 'Iron');

    await point(app, 'For the talk').click();
    await app.click('Merge into Main');
    const questions = page.getByRole('group', { name: 'Merge Talk into Main' });
    await questions.getByText('main.tex, line 3').waitFor();
    // Escape cancels the merge, and the document is as before.
    await questions.getByLabel('Keep Main').focus();
    await app.page.keyboard.press('Escape');
    await questions.waitFor({ state: 'detached' });
    expect(app.read('main.tex')).toBe(doc('We used iron.\n\nThe end.'));

    await app.click('Merge into Main');
    const merge = questions.getByRole('button', { name: 'Merge', exact: true });
    expect(await merge.isDisabled()).toBe(true);
    await questions.getByLabel('Keep Talk').check();
    await questions.getByText('Everything is chosen.').waitFor();
    await merge.click();
    await app.see('Talk is merged into Main. One file has changed.');
    expect(app.read('main.tex')).toBe(doc('We used wood.\n\nThe end of the talk.'));
    await point(app, 'Merged Talk').getByText('Main').waitFor();
    await point(app, 'For the talk').click();
    await page.getByText('which is in Main already').waitFor();
    expect(await page.getByRole('button', { name: 'Merge into Main' }).count()).toBe(0);

    // The next change there does not touch anything of Main, so nothing is asked.
    await app.click('Go to Talk');
    await app.see('You are on the branch Talk now.');
    await change('We used wood.\n\nThe end of the talk.\n\nThanks.', 'Thanks');
    await point(app, 'Merged Talk').click();
    await app.click('Go to Main');
    await app.see('You are on the branch Main now.');
    await point(app, 'Thanks').click();
    await app.click('Merge into Main');
    await app.see('Talk is merged into Main. One file has changed.');
    await app.page.keyboard.press('Escape');
    await page.waitFor({ state: 'detached' });
    expect(await app.editorText()).toContain('Thanks.');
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
