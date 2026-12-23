/**
 * Tests pasting spreadsheet cells in the complete app.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

/** Excel also puts a picture of the cells on the clipboard; it must be ignored. */
const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

const TEXT = '\\documentclass{article}\n\\begin{document}\nHello.\n\nBye.\n\\end{document}\n';
const CELLS = 'Beam\tLoad (kN)\tR&D\r\n[A]\t12.5\t50%\r\nB\t-3\t100%\r\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('pasting cells', () => {
  it.each(['Code', 'Visual'] as const)('makes a table in the %s view', async (view) => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const app = driver;
    const ink = await app.pdfInk();
    await app.view(view);
    await app.page.locator('.cm-line', { hasText: 'Hello.' }).click();
    await app.pasteCells(CELLS, PICTURE);
    if (view === 'Visual') await app.page.locator('.v-table td', { hasText: 'R&D' }).waitFor();
    else await app.page.locator('.cm-line', { hasText: '\\caption' }).waitFor();
    await app.page.keyboard.type('Loads');

    expect(await app.saved()).toBe(
      [
        '\\documentclass{article}',
        '\\usepackage{booktabs}',
        '\\begin{document}',
        'Hello.',
        '',
        '\\begin{table}[htbp]',
        '  \\centering',
        '  \\caption{Loads}',
        '  \\label{tab:table-1}',
        '  \\medskip',
        '  \\begin{tabular}{lrr}',
        '    \\toprule',
        '    Beam & Load (kN) & R\\&D \\\\',
        '    \\midrule',
        '    {[}A] & 12.5 & 50\\% \\\\',
        '    B & $-$3 & 100\\% \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{table}',
        '',
        'Bye.',
        '\\end{document}',
        '',
      ].join('\n'),
    );
    await app.see('No problems found.');
    await expect.poll(() => app.pdfInk(), { timeout: 10_000 }).toBeGreaterThan(ink);
  });

  it('keeps the cells as text inside another table', async () => {
    const text = TEXT.replace('Hello.', '\\begin{tabular}{ll}\na & b\n\\end{tabular}');
    driver = await AppDriver.start({ 'main.tex': text });
    await driver.page.locator('.cm-line', { hasText: 'a & b' }).click();
    await driver.page.keyboard.press('End');
    await driver.pasteCells('1\t2', PICTURE);
    expect(await driver.saved()).toBe(text.replace('a & b', 'a & b1\t2'));
  });
});

const LOADS = TEXT.replace(
  'Hello.',
  [
    'Hello.',
    '',
    '\\begin{table}[htbp]',
    '  \\centering',
    '  \\caption{Loads}',
    '  \\label{tab:loads}',
    '  \\begin{tabular}{lr}',
    '    \\hline',
    '    Case & Load \\\\',
    '    \\hline',
    '    One & $x^2$ \\\\',
    '    Two & 20 \\\\',
    '  \\end{tabular}',
    '\\end{table}',
  ].join('\n'),
);

describe('table cards', () => {
  const start = async (text = LOADS) => {
    driver = await AppDriver.start({ 'main.tex': text });
    await driver.click('Visual');
    return driver;
  };
  const cell = (row: number, column: number) =>
    driver.page.locator('.v-table tr').nth(row).locator('td').nth(column);
  const press = (title: string) =>
    driver.page
      .getByRole('toolbar', { name: 'Table' })
      .getByRole('button', { name: title })
      .click();

  it('are changed cell by cell with the keyboard', async () => {
    const { page } = await start();
    await cell(1, 0).click();
    await page.getByRole('textbox', { name: 'Row 2, column 1' }).waitFor();
    await page.keyboard.type('50% & more');
    await page.keyboard.press('Tab');
    // A cell with a formula shows its code.
    expect(await page.getByRole('textbox', { name: 'Row 2, column 2' }).inputValue()).toBe('$x^2$');
    await page.keyboard.press('End');
    await page.keyboard.type(' \\textbf{m}');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    // Tab in the last cell adds a row.
    await page.keyboard.press('Tab');
    await page.keyboard.type('Three');
    await page.keyboard.press('Tab');
    await page.keyboard.type('-3');
    expect(await driver.saved()).toBe(
      LOADS.replace('One & $x^2$', '50\\% \\& more & $x^2$ \\textbf{m}').replace(
        '    Two & 20 \\\\\n',
        '    Two & 20 \\\\\n    Three & $-$3 \\\\\n',
      ),
    );
    await driver.see('No problems found.');

    // Enter below the last row leaves the table.
    await page.keyboard.press('Enter');
    await page.getByRole('toolbar', { name: 'Table' }).waitFor({ state: 'hidden' });
    await page.keyboard.type('Next. ');
    expect(await driver.saved()).toContain('\\end{table}\nNext. \nBye.');
  });

  it('take back what was typed with Ctrl+Z, while the cell stays open', async () => {
    const { page } = await start();
    await cell(2, 1).click();
    await page.keyboard.type('77');
    await cell(1, 0).click();
    await page.keyboard.type('Uno');
    await page.keyboard.press('Control+z');
    const field = page.getByRole('textbox', { name: 'Row 2, column 1' });
    expect(await field.inputValue()).toBe('One');
    await page.keyboard.press('Control+z');
    expect(await driver.saved()).toBe(LOADS);
  });

  it('add, move and remove rows and columns', async () => {
    const { page } = await start();
    await cell(2, 0).click();
    await press('Move the row up');
    await press('Add a column on the right');
    await page.keyboard.type('new');
    await press('Center the column');
    if (process.env['SHOTS']) await page.screenshot({ path: process.env['SHOTS'] + '/t.png' });
    let text = await driver.saved();
    expect(text).toContain('{lcr}');
    expect(text).toMatch(/hline\n +Two & new & 20 \\\\\n +One & {2}& \$x\^2\$/);
    await press('Remove the column');
    await press('Remove the row');
    await press('Let the table continue on the next page');
    text = await driver.saved();
    expect(text).toContain('\\begin{longtable}{lr}');
    await driver.see('No problems found.');
    await press('Let the table continue on the next page');
    expect(await driver.saved()).toContain('\\begin{tabular}{lr}');
    await press('Delete the table');
    expect(await driver.saved()).not.toContain('Loads');
  });

  it('do not write half a command, which would break the table', async () => {
    const { page } = await start();
    await cell(2, 0).click();
    await page.keyboard.type('\\textbf{Tw');
    const field = page.getByRole('textbox', { name: 'Row 3, column 1' });
    expect(await field.getAttribute('aria-invalid')).toBe('true');
    await page.keyboard.type('o}');
    expect(await driver.saved()).toBe(LOADS.replace('Two', '\\textbf{Two}'));
    await page.keyboard.press('Escape');
    await cell(2, 0).locator('.v-bold', { hasText: 'Two' }).waitFor();
  });

  it('take several copied cells', async () => {
    await start();
    await cell(2, 1).click();
    await driver.pasteCells('1\t2\r\n3\t4\r\n', PICTURE);
    const text = await driver.saved();
    expect(text).toMatch(/Two & 1 & 2 \\\\\n +& 3 & 4 /);
    await driver.see('No problems found.');
  });
});
