/**
 * Tests managing files in the complete app: new chapters, renaming, copying, deleting, and finding
 * a text in all files.
 */

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { History, replaceText, ReviewStore } from '@reda/core';
import { AppDriver } from './appDriver.ts';

const MAIN = String.raw`\documentclass{report}
\begin{document}
\include{chapters/one}
\include{chapters/two}

\begin{thebibliography}{1}
\bibitem{a} A source.
\end{thebibliography}
\end{document}
`;
const FILES = {
  'main.tex': MAIN,
  'chapters/one.tex': '\\chapter{First}\nA beam is stiff.\n',
  'chapters/two.tex': '\\chapter{Second}\nTwo beams, and one Beam.\n',
};

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const list = () => driver.page.getByRole('navigation', { name: 'Files' });
const file = (name: string) => list().getByTitle(name, { exact: true });
const dialog = () => driver.page.getByRole('dialog');
const isOpen = (name: string) =>
  list().locator(`button[aria-current=true][title="${name}"]`).waitFor();
const exists = (name: string) => fs.existsSync(path.join(driver.project, name));
const versionNames = async () =>
  (await new History(driver.project).list()).versions.map(({ name }) => name);

/** Opens the menu of a file with the mouse and chooses something. */
async function choose(name: string, action: string): Promise<void> {
  await file(name).click({ button: 'right' });
  await driver.page.getByRole('menuitem', { name: action }).click();
}

it('adds a chapter, also when the main document is not open', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.open('chapters/one.tex');
  await driver.compiled();
  // Not saved yet, and it must not get lost.
  await driver.typeAfter('A beam', ' Still here.');
  await driver.click('New chapter');
  await dialog().getByLabel('Title').fill('Results & 50 % more');
  const place = dialog().getByLabel('Place in main.tex');
  expect(await place.locator('option').allTextContents()).toEqual([
    'Before “First” (chapters/one)',
    'After “First” (chapters/one)',
    'After “Second” (chapters/two), before the references',
  ]);
  expect(await place.inputValue()).toBe('2');
  await page.keyboard.press('Enter');
  await isOpen('chapters/results-50-more.tex');
  await dialog().waitFor({ state: 'detached' });
  // The cursor is below the heading.
  await page.keyboard.type('New words.');
  await driver.compiled();
  expect(await driver.saved('chapters/results-50-more.tex')).toBe(
    '\\chapter{Results \\& 50 \\% more}\n\nNew words.',
  );
  expect(driver.read('chapters/one.tex')).toContain('stiff. Still here.');
  expect(driver.read('main.tex')).toBe(
    MAIN.replace('{chapters/two}\n', '{chapters/two}\n\\include{chapters/results-50-more}\n'),
  );
  await driver.see('No problems found.');
  await page
    .getByRole('navigation', { name: 'Outline' })
    .getByText('Results & 50 % more')
    .waitFor();

  // In the open main document, at another place.
  await driver.open('main.tex');
  await driver.view('Visual');
  await driver.click('New chapter');
  await dialog().getByLabel('Title').fill('Start');
  await dialog().getByLabel('Place in main.tex').selectOption({ index: 0 });
  await driver.click('Add chapter');
  await isOpen('chapters/start.tex');
  expect(driver.read('main.tex')).toContain(
    '\\begin{document}\n\n\\include{chapters/start}\n\\include{chapters/one}',
  );
  await driver.compiled();
  await driver.see('No problems found.');
});

it('renames a file with the lines that name it, and keeps it open', async () => {
  driver = await AppDriver.launch(FILES, (project) => ({
    lastFolder: project,
    documents: { [path.join(project, 'main.tex')]: { ignored: ['x'] } },
  }));
  await driver.compiled();
  const { page } = driver;
  await driver.open('chapters/one.tex');
  await driver.compiled();
  await replaceText(driver.project, 'chapters/one.tex', 'stiff', 'very stiff', (text, change) =>
    new ReviewStore(driver.project).addEdit('chapters/one.tex', text, change),
  );
  await driver.see('The assistant made 1 change in 1 file.');
  await driver.typeAfter('A beam', ' Unsaved.');

  await choose('chapters/one.tex', 'Rename');
  await dialog().getByText('main.tex, line 3').waitFor();
  await dialog().getByText('\\include{chapters/one}').waitFor();
  // The part before the ending is selected.
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await dialog().getByRole('alert').getByText('two.tex already exists').waitFor();
  await dialog().getByRole('textbox').fill('beams');
  await page.keyboard.press('Enter');
  await isOpen('chapters/beams.tex');
  await dialog().waitFor({ state: 'detached' });
  await driver.compiled();
  await driver.see('No problems found.');
  expect(exists('chapters/one.tex')).toBe(false);
  expect(driver.read('main.tex')).toBe(MAIN.replace('chapters/one', 'chapters/beams'));
  expect(driver.read('chapters/beams.tex')).toContain('very stiff. Unsaved.');
  // The review and the undo history follow the file.
  await driver.see('The assistant made 1 change in 1 file.');
  const [entry] = await new ReviewStore(driver.project).list();
  expect(entry!.file).toBe('chapters/beams.tex');
  await page.locator('.cm-line', { hasText: 'A beam' }).click();
  await page.keyboard.press('Control+z');
  expect(await driver.saved('chapters/beams.tex')).not.toContain('Unsaved');

  await driver.click('History');
  const versions = page.getByRole('navigation', { name: 'Versions' });
  await versions.getByTitle('Before renaming chapters/one.tex').click();
  await driver.see('was chapters/one.tex then');
  await page.keyboard.press('Escape');

  // The main document, with the keyboard.
  await file('main.tex').focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Rename' }).waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await dialog().getByText('No other file names it').waitFor();
  await dialog().getByRole('textbox').fill('thesis');
  await page.keyboard.press('Enter');
  await file('thesis.tex').waitFor();
  await isOpen('chapters/beams.tex');
  await driver.compiled();
  await driver.see('No problems found.');
  const documents = driver.settings()['documents'] as object;
  expect(documents).toEqual({ [path.join(driver.project, 'thesis.tex')]: { ignored: ['x'] } });
});

it('copies, shows and deletes files', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.replaceRecycleBin();
  await driver.app.evaluate(({ shell }) => {
    shell.showItemInFolder = (shown) => void Object.assign(globalThis, { shown });
  });
  await file('chapters/two.tex').hover();
  await list().getByRole('button', { name: 'More for chapters/two.tex' }).click();
  await page.getByRole('menuitem', { name: 'Show in folder' }).click();
  await vi.waitFor(async () => {
    const shown = await driver.app.evaluate(() => (globalThis as { shown?: string }).shown);
    expect(shown).toBe(path.join(driver.project, 'chapters', 'two.tex'));
  });

  await choose('chapters/two.tex', 'Duplicate');
  await isOpen('chapters/two-copy.tex');
  expect(driver.read('chapters/two-copy.tex')).toBe(FILES['chapters/two.tex']);
  await driver.compiled();

  // The open file: the main document opens instead.
  await driver.open('chapters/two.tex');
  await driver.typeAfter('Two beams', ' Last words.');
  await choose('chapters/two.tex', 'Delete');
  await dialog().getByText('main.tex, line 4').waitFor();
  await dialog().getByRole('button', { name: 'Move to the recycle bin' }).click();
  await isOpen('main.tex');
  await file('chapters/two.tex').waitFor({ state: 'detached' });
  expect(exists('chapters/two.tex')).toBe(false);
  expect(driver.read('main.tex')).toBe(MAIN.replace('\\include{chapters/two}\n', ''));
  await driver.see('chapters/two.tex is in the recycle bin.');
  await driver.compiled();
  await driver.see('No problems found.');
  await vi.waitFor(async () => {
    const names = await versionNames();
    expect(names).toContain('Before deleting chapters/two.tex');
    expect(names).toContain('Deleted chapters/two.tex');
  });
  const saved = await new History(driver.project).list();
  const before = saved.versions.find(({ name }) => name === 'Before deleting chapters/two.tex')!;
  const changes = await new History(driver.project).compare(before.id);
  expect(changes.find((change) => change.file === 'chapters/two.tex')!.texts!.before).toContain(
    'Last words.',
  );

  // The main document, when the lines stay.
  await choose('chapters/one.tex', 'Delete');
  await dialog().getByLabel('Remove the file from this line too').uncheck();
  await dialog().getByText('Without the file, the document cannot be compiled.').waitFor();
  await page.keyboard.press('Escape');
  await dialog().waitFor({ state: 'detached' });
  expect(exists('chapters/one.tex')).toBe(true);
  await choose('main.tex', 'Delete');
  await dialog().getByText('This is a complete document').waitFor();
  await dialog().getByRole('button', { name: 'Move to the recycle bin' }).click();
  await file('main.tex').waitFor({ state: 'detached' });
  await isOpen('chapters/one.tex');
});

it('finds a text in all files, and replaces it', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  const panel = page.getByRole('region', { name: 'Find in all files' });
  await page.keyboard.press('Control+Shift+F');
  await panel.getByLabel('Find', { exact: true }).waitFor();
  await page.keyboard.type('beam');
  await panel.getByText('3 places in 2 files').waitFor();
  const inTwo = panel.getByRole('region', { name: 'chapters/two.tex' });
  expect(await inTwo.locator('mark').allTextContents()).toEqual(['beam', 'Beam']);

  await driver.view('Visual');
  await inTwo.getByRole('button', { name: 'one Beam' }).last().click();
  await isOpen('chapters/two.tex');
  // The place is selected, so typing replaces it. The list follows, also before it is saved.
  await page.keyboard.type('rod');
  await panel.getByText('2 places in 2 files').waitFor();
  await panel.getByRole('button', { name: 'Whole words only' }).click();
  await panel.getByText('1 place in 1 file').waitFor();
  await panel.getByRole('button', { name: 'Whole words only' }).click();
  await panel.getByRole('button', { name: 'Match case' }).click();
  await panel.getByText('2 places in 2 files').waitFor();

  // Another program adds one, and the list follows.
  driver.write('chapters/one.tex', '\\chapter{First}\nA beam is a beam.\n');
  await panel.getByText('3 places in 2 files').waitFor();
  await panel.getByLabel('Replace with').fill('plate $1');
  await panel.getByRole('button', { name: 'Replace all 3' }).click();
  await driver.see('Replaced 3 places in 2 files.');
  await panel.getByText('Nothing found.').waitFor();
  expect(driver.read('chapters/one.tex')).toBe('\\chapter{First}\nA plate $1 is a plate $1.\n');
  expect(driver.read('chapters/two.tex')).toContain('Two plate $1s, and one rod.');
  expect(await driver.editorText()).toContain('and one rod.');
  // One step in the open file, and the history has everything.
  await page.locator('.cm-line', { hasText: 'and one rod' }).click();
  await page.keyboard.press('Control+z');
  expect(await driver.saved('chapters/two.tex')).toContain('Two beams, and one rod.');
  expect(await versionNames()).toContain('Before replacing “beam” with “plate $1”');

  // Unsaved edits and a newer file on the disk: nothing is replaced before the user decides.
  await panel.getByText('1 place in 1 file').waitFor();
  driver.write('chapters/two.tex', 'Someone else.\n');
  await driver.typeAfter('and one rod', ' Mine.');
  await panel.getByRole('button', { name: 'Replace', exact: true }).click();
  await driver.see('Which version do you want to keep?');
  expect(driver.read('chapters/two.tex')).toBe('Someone else.\n');
  await driver.click('Use the other version');

  await panel.getByLabel('Find', { exact: true }).focus();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
});

it('has the actions in the command box', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  for (const [query, title] of [
    ['new chapter', 'New chapter'],
    ['rename file', 'Rename main.tex'],
    ['delete file', 'Delete main.tex?'],
  ] as const) {
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog', { name: 'Commands' }).waitFor();
    await page.keyboard.type(query);
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: title }).waitFor();
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'detached' });
  }
  expect(driver.read('main.tex')).toBe(MAIN);
});
