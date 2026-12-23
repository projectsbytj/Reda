/**
 * Tests the first start, the recent folders, the settings and the shortcuts in the complete app.
 */

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = '\\documentclass{article}\n\\begin{document}\nHello there\n\\end{document}\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('the first start', () => {
  it('opens a sample that compiles, and never replaces it', async () => {
    driver = await AppDriver.launch({}, () => ({}));
    await driver.see('Welcome to Reda');
    expect(await driver.page.getByText('Recent folders').count()).toBe(0);
    await driver.click('Try the sample document');
    await driver.compiled();
    await driver.see('No problems found.');
    expect(await driver.pdfInk()).toBeGreaterThan(1000);

    const file = path.join(driver.folder, 'Reda sample', 'main.tex');
    fs.writeFileSync(file, TEXT);
    await driver.click('Recent folders');
    await driver.click('Open the sample document');
    await expect.poll(() => driver.editorText()).toContain('Hello there');
    expect(fs.readFileSync(file, 'utf8')).toBe(TEXT);
  });
});

describe('recent folders', () => {
  it('opens one, and explains when one is gone', async () => {
    driver = await AppDriver.launch({ 'main.tex': TEXT }, (project) => ({
      recentFolders: [path.join(project, '..', 'gone'), project],
    }));
    await driver.click(/^gone/);
    await driver.see(/gone does not exist anymore/);
    await driver.click(/^project/);
    await driver.compiled();
    expect(await driver.editorText()).toContain('Hello there');
    expect(driver.settings()['recentFolders']).toEqual([path.join(driver.folder, 'project')]);

    await driver.click('Recent folders');
    const item = driver.page.locator('#folder-menu').getByRole('button', { name: /^project/ });
    await item.waitFor();
    await driver.page.keyboard.press('Escape');
    await item.waitFor({ state: 'hidden' });
  });
});

describe('settings', () => {
  it('changes the colors and the delay, and remembers both', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const background = () =>
      driver.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await driver.page.keyboard.press('Control+,');
    const dialog = driver.page.getByRole('dialog', { name: 'Settings' });
    await dialog.getByLabel('Colors').selectOption('light');
    const light = await background();
    await dialog.getByLabel('Colors').selectOption('dark');
    await expect.poll(background).not.toBe(light);
    await dialog.getByLabel(/Compile after/).selectOption('5000');
    await expect
      .poll(() => driver.settings())
      .toMatchObject({ theme: 'dark', compileDelayMs: 5000 });
    await driver.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  });
});

describe('shortcuts', () => {
  it('formats text in the code view', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const { keyboard } = driver.page;
    await driver.typeAfter('Hello', '');
    await keyboard.press('Control+Shift+ArrowLeft');
    await keyboard.press('Control+b');
    expect(await driver.editorText()).toContain('Hello \\textbf{there}');
    await keyboard.press('Control+b');
    expect(await driver.editorText()).toContain('Hello there');
    await keyboard.press('End');
    await keyboard.press('Control+Shift+E');
    await keyboard.type('x');
    expect(await driver.saved()).toContain('Hello there\\(x\\)\n');
  });
});
