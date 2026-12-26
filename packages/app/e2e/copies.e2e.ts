/**
 * Tests second copies in the real app: turning them on, a drive that disappears, closing, and
 * opening a project from its copy on a computer where Reda is new.
 */

import fs from 'node:fs';
import path from 'node:path';
import { History, listCopies } from '@reda/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Answers the next dialogs for a folder with these folders. */
const answerWith = (...folders: string[]) =>
  driver.app.evaluate(({ dialog }, answers) => {
    dialog.showOpenDialog = async () => {
      const folder = answers.shift();
      return { canceled: !folder, filePaths: folder ? [folder] : [] };
    };
  }, folders);

/** Creates an empty folder beside the project. */
function makeFolder(name: string): string {
  const folder = path.join(driver.folder, name);
  fs.mkdirSync(folder);
  return folder;
}

/** Turns the copies on in the settings and waits for the first one. */
async function turnOn(place: string): Promise<void> {
  await answerWith(place);
  await driver.page.keyboard.press('Control+,');
  await driver.page.getByLabel('Keep a second copy of every project').click();
  await driver.see(/^Last copy of this project/);
}

/** Closes the settings. While they disappear, their keyboard shortcut does nothing. */
async function closeSettings(): Promise<void> {
  await driver.page.keyboard.press('Escape');
  await driver.page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden' });
}

/** The files of the only copy in a folder. */
async function copied(place: string, file: string): Promise<string> {
  const [found] = await listCopies(place);
  return fs.readFileSync(path.join(found!.folder, 'project', file), 'utf8');
}

describe('second copies', () => {
  it('follow the project, wait for a missing drive and are finished while closing', async () => {
    driver = await AppDriver.start({ 'main.tex': doc('Hello.'), 'data.xlsx': 'numbers' });
    const place = makeFolder('usb');
    const settings = driver.page.getByRole('dialog', { name: 'Settings' });

    // A folder in the project is refused, in the same window.
    await answerWith(driver.project);
    await driver.page.keyboard.press('Control+,');
    await settings.getByLabel('Keep a second copy of every project').click();
    await settings.getByText(/is inside this project/).waitFor();
    await closeSettings();

    await turnOn(place);
    expect(await copied(place, 'main.tex')).toBe(doc('Hello.'));
    expect(await copied(place, 'data.xlsx')).toBe('numbers');
    await settings.getByText(/on the same disk/).waitFor();
    await closeSettings();

    await driver.typeAfter('Hello', ' More.');
    await driver.page.keyboard.press('Control+,');
    await settings.getByRole('button', { name: 'Copy now' }).click();
    await vi.waitFor(
      async () => expect(await copied(place, 'main.tex')).toContain('More.'),
      10_000,
    );
    await settings.getByText(/^Last copy of this project/).waitFor();

    // The drive is gone, and three days pass.
    fs.renameSync(place, `${place} away`);
    await driver.page.evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 3 * 24 * 60 * 60_000 + 60_000;
    });
    await settings.getByRole('button', { name: 'Copy now' }).click();
    await settings.getByText(/not there now/).waitFor();
    await closeSettings();
    await driver.page.locator('footer').getByText('Last second copy: 3 days ago').click();
    await settings.waitFor();
    await closeSettings();

    fs.renameSync(`${place} away`, place);
    await driver.typeAfter('More', ' Last words.');
    await driver.close();
    expect(await copied(place, 'main.tex')).toContain('Last words.');
    const [found] = await listCopies(place);
    expect(found).toMatchObject({ name: 'project', isComplete: true });
    const history = new History(path.join(found!.folder, 'project'));
    expect((await history.list()).versions).toHaveLength(2);
  });

  it('open on a computer where Reda is new, with the history', async () => {
    driver = await AppDriver.start({
      'main.tex': doc('One.'),
      'parts/data.csv': 'a,b\n1,2\n',
    });
    const place = makeFolder('usb');
    await turnOn(place);
    await closeSettings();
    await driver.typeAfter('One', ' Two.');
    await driver.close();
    const usb = path.join(driver.folder, '..', `reda usb ${process.pid}`);
    fs.renameSync(place, usb);
    await driver.dispose();

    driver = await AppDriver.launch({}, () => ({}));
    const documents = makeFolder('my documents');
    await driver.see('Welcome to Reda');
    await answerWith(usb, documents);
    await driver.click('Open from a second copy');
    const dialog = driver.page.getByRole('dialog', { name: 'Open from a second copy' });
    await dialog.getByRole('button', { name: 'Choose a folder' }).click();
    const item = dialog.getByRole('button', { name: /^project/ });
    await item.waitFor();
    await item.click();
    await dialog.waitFor({ state: 'hidden' });
    await driver.compiled();
    expect(await driver.editorText()).toContain('One. Two.');
    const restored = path.join(documents, 'project');
    expect(fs.readFileSync(path.join(restored, 'parts/data.csv'), 'utf8')).toBe('a,b\n1,2\n');

    await driver.click('History');
    const versions = driver.page.getByRole('navigation', { name: 'Versions' }).locator('li button');
    await expect.poll(() => versions.count()).toBe(2);
    await versions.last().click();
    await driver.click('Restore this version');
    await driver.see(/You are on the branch/);
    expect(fs.readFileSync(path.join(restored, 'main.tex'), 'utf8')).toBe(doc('One.'));
    // The copy itself is as before.
    expect(await copied(usb, 'main.tex')).toContain('Two.');
    fs.rmSync(usb, { recursive: true });
  });
});
