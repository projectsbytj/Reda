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
    await app.page.locator('.cm-line', { hasText: '\\caption' }).waitFor();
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
