/**
 * Tests the command box (Ctrl+K) in the complete app.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT =
  '\\documentclass{article}\n\\begin{document}\nFirst words\n\nSecond part\n\\end{document}\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const box = () => driver.page.getByRole('dialog', { name: 'Commands' });
const active = () => box().locator('li[aria-selected=true]');

/** Waits until the box is gone, and not only hidden. */
const closed = () =>
  driver.page.locator('dialog[aria-label=Commands]').waitFor({ state: 'detached' });

/** Opens the box with the keyboard and searches. */
async function search(query: string): Promise<void> {
  await driver.page.keyboard.press('Control+k');
  await box().waitFor();
  await driver.page.keyboard.type(query);
}

async function run(query: string, label: string): Promise<void> {
  await search(query);
  await expect.poll(() => active().textContent()).toContain(label);
  await driver.page.keyboard.press('Enter');
  await closed();
}

describe('the command box', () => {
  it('changes the text at the cursor in the visual view', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const { page } = driver;
    await driver.view('Visual');
    await driver.typeAfter('First words', '');
    await run('how do I add a new paragraph', 'New paragraph');
    await page.keyboard.type('Added');
    await run('underline', 'Underline');
    await page.keyboard.type('marked');
    expect(await driver.saved()).toContain(
      'First words\n\nAdded\\underline{marked}\n\nSecond part',
    );

    await run('add tabel', 'Table');
    expect(await driver.saved()).toContain('\\begin{tabular}');

    // The focus must go to the equation, and not back to the text.
    await driver.typeAfter('Second part', ' ');
    await run('fraction', 'Fraction');
    await page.locator('math-field').waitFor();
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    // Keys that came before the equation was ready are handled a moment later.
    await page.locator('math-field').waitFor({ state: 'detached' });
    expect(await driver.saved()).toMatch(/Second part \\\(x\\\)/);
  });

  it('changes the text in the code view', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    await driver.view('Code');
    await driver.typeAfter('First words', '');
    await run('paragraph', 'New paragraph');
    await driver.page.keyboard.type('Added');
    await run('line break', 'Line break');
    await driver.page.keyboard.type('below');
    expect(await driver.saved()).toContain('First words\n\nAdded\\\\\nbelow\n\nSecond part');
  });

  it('opens other parts of Reda, and explains what it cannot do', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const { page } = driver;
    await driver.view('Visual');

    await search('center text');
    await box().getByText('This one is done by hand.').waitFor();
    await box().getByLabel('LaTeX code').getByText('\\begin{center}').waitFor();
    await page.keyboard.press('Enter');
    expect(await box().isVisible()).toBe(true);
    await page.keyboard.press('Escape');
    await closed();

    await run('margins', 'Margins');
    await page.getByRole('region', { name: 'Document settings' }).waitFor();
    await run('cite', 'Citation');
    await page.getByRole('dialog', { name: 'Insert a citation' }).waitFor();
    // Only one window at a time.
    await page.keyboard.press('Control+k');
    expect(await box().count()).toBe(0);
    await page.keyboard.press('Escape');
    await closed();
    await run('find', 'Find and replace');
    await page.locator('.cm-search').waitFor();
    await run('older version', 'Version history');
    await search('bold');
    await box().getByText('Close the version history first.').waitFor();
    await page.keyboard.press('Escape');
    await closed();
    expect(driver.read('main.tex')).toBe(TEXT);
  });

  it('is there without a project, from the button', async () => {
    driver = await AppDriver.launch({}, () => ({}));
    await driver.see('Welcome to Reda');
    await driver.click('Commands');
    await driver.page.keyboard.type('table');
    await box().getByText('Open a folder or make a new document first.').waitFor();
    await driver.page.keyboard.press('Escape');
    await closed();
    await run('new document', 'New document');
    await driver.page.getByRole('dialog', { name: /new document/i }).waitFor();
  });
});
