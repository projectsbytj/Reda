/**
 * Tests the list of symbols in the complete app.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\usepackage{siunitx}
\begin{document}
\tableofcontents

\section{Bending}
The stress is
\[ \sigma_{max} = \frac{M}{W} \]
\input{part}
\end{document}
`;
const FILES = { 'main.tex': TEXT, 'part.tex': '\\section{Mass}\r\nHere $\\dot{m} = n k$.\r\n' };

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Opens the panel from the Insert menu. */
async function openPanel() {
  const { page } = driver;
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: /^Symbol list/ }).click();
  return page.getByRole('region', { name: 'Symbol list' });
}

it('writes the list, keeps it up to date, and checks it', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.compiled();
  await driver.view('Visual');
  // From a chapter, the list goes into the main document.
  await driver.open('part.tex');
  let panel = await openPanel();
  await panel.getByText('The equations have 6 symbols.').waitFor();
  await panel.getByRole('button', { name: 'Add the list to the document' }).click();
  await page.locator('.v-table').getByText('Meaning', { exact: true }).waitFor();

  // The cursor is in the first field.
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Meaning of k',
  );
  await page.keyboard.type('50 % factor');
  await page.keyboard.press('Tab');
  await page.keyboard.type('-');
  await panel.getByLabel('Meaning of M', { exact: true }).fill('Bending moment');
  await panel.getByLabel('Unit of M', { exact: true }).fill('N mm');
  await panel.getByLabel('Unit of σ_max').fill('N/mm^2');
  await panel.getByRole('button', { name: 'Leave out n' }).click();
  await panel.getByText('Left out:').waitFor();
  await page.locator('.v-table').getByText('Bending moment').waitFor();
  const text = await driver.saved();
  await driver.see('No problems found.');
  expect(text).toContain(
    '\\tableofcontents\n\n\\section*{Symbols}\n% Symbol list of Reda. Left out: n\n',
  );
  expect(text).toContain(
    '  $k$ & 50 \\% factor & -- \\\\\n  $M$ & Bending moment & \\unit{\\newton\\milli\\metre} \\\\\n',
  );
  expect(text).toContain(
    '$\\sigma_{max}$ &  & \\unit[per-mode=symbol]{\\newton\\per\\milli\\metre\\squared} \\\\',
  );
  expect(driver.read('part.tex')).toBe(FILES['part.tex']);

  // A cell of the table is the same as a field of the panel.
  await page.locator('.v-table').getByText('Bending moment').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Moment');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => panel.getByLabel('Meaning of M', { exact: true }).inputValue())
    .toBe('Moment');

  // The check finds what is open, and leads to the equation.
  await driver.click('Check document');
  const check = page.getByRole('region', { name: 'Check before handing in' });
  await check.getByText('has no meaning in the symbol list').first().waitFor();
  expect(await check.getByText('has no meaning in the symbol list').count()).toBe(3);
  await check.getByRole('button', { name: /^ṁ has no meaning/u }).click();
  await driver.see('Mass');
  await check.getByRole('button', { name: 'Close the check' }).click();

  // A new symbol, and one that is gone.
  driver.write('part.tex', '\\section{Mass}\nHere $\\dot{m} = n q_{1}$.\n');
  const open = panel.getByRole('region', { name: 'Not in the list yet' });
  await open.getByLabel('Meaning of q_1').fill('Flow');
  await page.keyboard.press('Enter');
  await open.waitFor({ state: 'detached' });
  await panel.getByText('not in the document any more').waitFor();
  await panel.getByLabel('Another symbol').fill('\\alpha');
  await panel.getByLabel('Meaning of the other symbol').fill('Angle');
  await page.keyboard.press('Enter');
  await panel.getByLabel('Meaning of α').waitFor();
  await panel.getByRole('button', { name: 'Add n again' }).click();
  await panel.getByLabel('Meaning of n').waitFor();
  await panel.getByRole('button', { name: 'Close' }).click();
  const later = await driver.saved();
  expect(later).toContain('% Symbol list of Reda.\n');
  expect(later).toContain('  $q_{1}$ & Flow &  \\\\\n');
  expect(later).toContain('  $k$ & 50 \\% factor');
  expect(later).toContain('  $\\alpha$ & Angle &  \\\\\n');

  // It is read from the document again.
  panel = await openPanel();
  expect(await panel.getByLabel('Meaning of q_1').inputValue()).toBe('Flow');
  expect(await panel.getByLabel('Unit of σ_max').inputValue()).toBe('N/mm²');
});

it('takes the new list back in one step', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT.replace('\\input{part}\n', '') });
  const { page } = driver;
  await driver.compiled();
  // The command box knows it too.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('nomenclature');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Symbol list' });
  await panel.getByRole('button', { name: 'Add the list to the document' }).click();
  await panel.getByLabel('Meaning of W').waitFor();
  expect(await driver.saved()).toContain('\\usepackage{longtable}\n\\usepackage{booktabs}\n');
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('Control+z');
  expect(await driver.saved()).toBe(TEXT.replace('\\input{part}\n', ''));
});
