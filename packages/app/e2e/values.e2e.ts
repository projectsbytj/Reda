/**
 * Tests the values of a report in the complete app.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\begin{document}
The beam bends by 4.27 mm at most. A limit of 4.27~mm is fine, and $x = 4.27$.

Again 4.27 mm here.
\input{part}
\end{document}
`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

it('makes a number a value, changes it everywhere, and removes it', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT, 'part.tex': 'The end has 4.27 mm too.\n' });
  const { page } = driver;
  const panel = page.getByRole('region', { name: 'Values' });
  const same = page.getByRole('region', { name: 'The same number' });
  await driver.compiled();
  await driver.view('Visual');

  // Select "4.27 mm" with the keys, from the first row of a line that wraps.
  await page.locator('.cm-line', { hasText: 'The beam' }).click({ position: { x: 3, y: 10 } });
  await page.keyboard.press('Home');
  for (let i = 0; i < 'The beam bends by '.length; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < '4.27 mm'.length; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Make this a value' }).click();
  expect(await panel.getByLabel('Unit of the new value').inputValue()).toBe('mm');
  await page.keyboard.type('sum');
  await page.keyboard.press('Enter');
  await panel.getByText('Use at least two words.').waitFor();
  await panel.getByLabel('Name of the new value').fill('Max deflection');
  await page.keyboard.press('Enter');

  // The same number in the same file and in the included one, one after the other.
  await same.getByText('4.27 mm is here too. Use Max deflection?').waitFor();
  await same.getByRole('button', { name: 'Skip' }).click();
  await same.getByRole('button', { name: 'Replace' }).click();
  await driver.see('The end has');
  await same.getByRole('button', { name: 'Replace' }).click();
  await same.waitFor({ state: 'detached' });
  await driver.compiled();
  await driver.see('No problems found.');
  expect(await driver.saved('part.tex')).toBe('The end has \\maxDeflection{} too.\n');
  const main = driver.read('main.tex');
  expect(main).toContain('\\input{values}\n\\begin{document}');
  expect(main).toContain('bends by \\maxDeflection{} at most. A limit of 4.27~mm');
  expect(main).toContain('Again \\maxDeflection{} here.');

  // Changing it once changes all places.
  await panel.getByText('used 3 times').waitFor();
  await panel.getByLabel('Number of Max deflection').fill('5.1');
  await page.keyboard.press('Enter');
  await page.locator('.v-value', { hasText: '5.1' }).waitFor();
  expect(driver.read('values.tex')).toContain('{\\qty{5.1}{\\milli\\metre}} % Max deflection');
  await page.locator('.v-value').hover();
  await page.locator('.reference-tip', { hasText: 'Max deflection' }).waitFor();

  // A script can write the file as well.
  driver.write(
    'values.tex',
    `${driver.read('values.tex')}\\newcommand{\\loadCaseTwo}{\\qty{7}{\\kilo\\newton}}\n`,
  );
  await panel.getByText('load case two').waitFor();
  await panel.getByRole('button', { name: 'Remove load case two' }).click();
  await panel.getByText('load case two').waitFor({ state: 'detached' });
  expect(driver.read('values.tex')).not.toContain('loadCaseTwo');
});
