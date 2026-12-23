/**
 * Tests the panel with the document settings: every choice must arrive in the file and the PDF.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const DOCUMENT = [
  '\\documentclass[a4paper]{article}',
  '\\usepackage{amsmath}',
  '\\title{Old title}',
  '\\author{A. Student}',
  '\\begin{document}',
  '\\maketitle',
  'Some text.',
  '\\end{document}',
  '',
].join('\n');

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const panel = () => driver.page.getByRole('region', { name: 'Document settings' });
const saved = (code: string) =>
  expect.poll(() => driver.read('main.tex'), { timeout: 20_000 }).toContain(code);

describe('document settings', () => {
  it('change the file and the PDF', async () => {
    driver = await AppDriver.start({ 'main.tex': DOCUMENT });
    await driver.click('Visual');
    await driver.page.locator('.cm-visual .v-chip', { hasText: 'Document settings' }).click();

    await panel().getByLabel('Title').fill('Beams & bars');
    await panel().getByLabel('Title').press('Enter');
    await saved('\\title{Beams \\& bars}');
    await panel().getByLabel('Margins').selectOption('Other…');
    await panel().getByLabel('Margins, other').fill('3 cm');
    await panel().getByLabel('Margins, other').press('Enter');
    await saved('\\geometry{margin=3cm}');
    await panel().getByLabel('Font size').selectOption('12 pt');
    await panel().getByLabel('Line spacing').selectOption('One and a half');
    await panel().getByLabel('Columns').selectOption('Two');
    await panel().getByLabel('Page numbers').selectOption('None');
    await saved('\\pagenumbering{gobble}');
    await saved('\\documentclass[a4paper,12pt,twocolumn]{article}');
    await panel().getByText('Custom (1)').waitFor();
    await driver.compiled();
    await driver.see('No problems found.');
    if (process.env['SHOTS'])
      await driver.page.screenshot({ path: process.env['SHOTS'] + '/q.png' });
    expect(await panel().getByLabel('Citations').isDisabled()).toBe(true);

    // Every choice is one step for undo, and the panel follows.
    await driver.page.locator('.cm-line', { hasText: 'Some text' }).click();
    await driver.page.keyboard.press('Control+z');
    await expect.poll(() => panel().getByLabel('Page numbers').inputValue()).toBe('');

    await panel().getByRole('button', { name: 'Edit code' }).click();
    await driver.page.locator('.v-code', { hasText: 'amsmath' }).waitFor();
  });

  it('lead from an included file to the main document', async () => {
    driver = await AppDriver.start({
      'main.tex': DOCUMENT.replace('Some text.', '\\input{part}'),
      'part.tex': 'A part.\n',
    });
    await driver.open('part.tex');
    await driver.compiled();
    await driver.page
      .getByRole('toolbar')
      .getByRole('button', { name: 'Document settings' })
      .click();
    await panel().getByRole('button', { name: 'Open main.tex' }).click();
    expect(await panel().getByLabel('Title').inputValue()).toBe('Old title');
  });
});
