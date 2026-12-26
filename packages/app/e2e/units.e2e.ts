/**
 * Tests numbers with units in the complete app: how they look, how they are changed, and the
 * button that offers to write them.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\usepackage{siunitx}
\begin{document}
\section{Load of \qty{5}{\kilo\newton}}
A moment of \qty{5}{\newton\metre} and a speed of \SI{3}{\metre\per\second} here.

Rounded: \qty[round-mode=places]{1.234}{\metre} stays code.

\begin{tabular}{ll}
  Length & \qty{2}{\milli\metre} \\
\end{tabular}

The end.
\end{document}
`;
const EMPTY = '\\documentclass{article}\n\\begin{document}\nThe beam.\n\\end{document}\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const quantity = (text: string) =>
  driver.page.locator('.v-quantity', {
    hasText: new RegExp(`^${text.replaceAll('_', '\u202f')}$`),
  });
const box = () => driver.page.getByRole('group', { name: 'Number with unit' });
const offer = (text: string) =>
  driver.page.getByRole('button', { name: `Write as ${text.replaceAll('_', '\u202f')}` });
/** Longer than the button waits. */
const pause = () => driver.page.waitForTimeout(700);

it('shows quantities as in the PDF and changes them in a box', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT });
  const { page } = driver;
  await driver.view('Visual');

  await quantity('5_N_m').waitFor();
  await quantity('3_m_s⁻¹').waitFor();
  await quantity('5_kN').waitFor();
  await page.locator('.v-table .v-quantity', { hasText: 'mm' }).waitFor();
  await page.locator('.v-chip', { hasText: '\\qty' }).waitFor();
  const weight = (element: Element) => getComputedStyle(element).fontWeight;
  expect(await quantity('5_kN').evaluate(weight)).toBe('400');

  // The number has the focus. Enter writes both as one step.
  await quantity('5_N_m').click();
  await box().getByText('In the PDF: 5').waitFor();
  await page.keyboard.type('7.5');
  await page.keyboard.press('Tab');
  await page.keyboard.type('kN/m^2');
  await box().getByText('In the PDF: 7.5').waitFor();
  await page.keyboard.press('Enter');
  await box().waitFor({ state: 'detached' });
  await quantity('7.5_kN/m²').waitFor();
  expect(await driver.saved()).toContain(
    'of \\qty[per-mode=symbol]{7.5}{\\kilo\\newton\\per\\metre\\squared} and',
  );
  await page.keyboard.press('Control+z');
  await quantity('5_N_m').waitFor();

  // The older command stays. Escape closes the box and keeps what was typed, as in other cards.
  await quantity('3_m_s⁻¹').click();
  await page.keyboard.type('4');
  await page.keyboard.press('Escape');
  await quantity('4_m_s⁻¹').waitFor();
  expect(await driver.saved()).toBe(TEXT.replace('\\SI{3}', '\\SI{4}'));

  // Something that is no unit is refused, and the document stays as it is.
  await quantity('4_m_s⁻¹').click();
  await box().getByLabel('Unit').fill('beams');
  await page.keyboard.press('Enter');
  await box().getByText('Reda does not know the unit "beams".').waitFor();
  expect(await box().getByLabel('Unit').getAttribute('aria-invalid')).toBe('true');
  // A click in the text closes the box. A valid number would be kept.
  await page.locator('.cm-line', { hasText: 'The end.' }).click();
  await box().waitFor({ state: 'detached' });
  await quantity('4_m_s⁻¹').waitFor();
  await quantity('4_m_s⁻¹').click();
  await page.keyboard.type('6');
  await page.locator('.cm-line', { hasText: 'The end.' }).click();
  await quantity('6_m_s⁻¹').waitFor();
  await page.keyboard.press('End');
  await page.keyboard.type(' Fine.');
  expect(await driver.saved()).toContain('The end. Fine.');

  // In a heading, and as code.
  await quantity('5_kN').click();
  await page.keyboard.type('8');
  await box().getByRole('button', { name: 'Done' }).click();
  await quantity('8_kN').click();
  await box().getByRole('button', { name: 'Edit as code' }).click();
  await page.locator('.v-code', { hasText: '\\qty{8}' }).first().waitFor();
  await driver.saved();
  await driver.see('No problems found.');
});

it('offers to write a typed number with its unit', async () => {
  driver = await AppDriver.start({ 'main.tex': EMPTY });
  const { page } = driver;
  await driver.view('Visual');

  await driver.typeAfter('The beam.', ' It carries 5 A');
  await pause();
  expect(await page.locator('.quantity-offer').count()).toBe(0);
  await page.keyboard.type(' students and 5 Nm');
  await offer('5_N_m').waitFor();
  // Typing on makes it disappear, and Escape too.
  await page.keyboard.type(' and');
  await page.locator('.quantity-offer').waitFor({ state: 'detached' });
  await page.keyboard.type(' 4.27 mm');
  await offer('4.27_mm').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.quantity-offer').waitFor({ state: 'detached' });

  // Tab writes it, with the package. One step of undo takes both back.
  await page.keyboard.type(' or 9.81 m/s^2');
  await offer('9.81_m/s²').waitFor();
  await page.keyboard.press('Tab');
  await quantity('9.81_m/s²').waitFor();
  await page.keyboard.type(' now');
  const text = await driver.saved();
  expect(text).toBe(
    EMPTY.replace('{article}\n', '{article}\n\\usepackage{siunitx}\n').replace(
      'The beam.',
      'The beam. It carries 5 A students and 5 Nm and 4.27 mm or ' +
        '\\qty[per-mode=symbol]{9.81}{\\metre\\per\\second\\squared} now',
    ),
  );
  await driver.see('No problems found.');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await quantity('9.81_m/s²').waitFor({ state: 'detached' });
  expect(await driver.saved()).not.toContain('siunitx');

  // A selected number still becomes a value.
  await page.keyboard.press('End');
  await page.keyboard.type(' for 7 kN');
  await offer('7_kN').click();
  await quantity('7_kN').waitFor();
  await page.keyboard.type(' or 8 kN');
  await offer('8_kN').waitFor();
  for (let i = 0; i < '8 kN'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.getByRole('button', { name: 'Make this a value' }).waitFor();
  expect(await page.locator('.quantity-offer').count()).toBe(0);

  // It can be switched off for good, and on again.
  await page.keyboard.press('End');
  await page.keyboard.type(' or 6 kN');
  await offer('6_kN').waitFor();
  await page.getByRole('button', { name: 'Do not offer this again' }).click();
  await page.keyboard.type(' or 3 kN');
  await pause();
  expect(await page.locator('.quantity-offer').count()).toBe(0);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('offer quantities');
  await page.keyboard.press('Enter');
  await driver.see('a button offers to write it properly');
});

it('inserts a new quantity, and explains the package in an included file', async () => {
  driver = await AppDriver.start({
    // With the line breaks of Windows, which must stay.
    'main.tex': EMPTY.replace('The beam.', 'The beam.\n\\input{part}').replaceAll('\n', '\r\n'),
    'part.tex': 'The part\n',
  });
  const { page } = driver;
  await driver.view('Visual');
  await driver.typeAfter('The beam.', ' ');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: /^Quantity with unit/ }).click();
  await page.keyboard.type('20');
  await page.keyboard.press('Tab');
  await page.keyboard.type('°C');
  await box().getByText('In the PDF: 20').waitFor();
  await page.keyboard.press('Enter');
  await quantity('20_°C').waitFor();
  await page.keyboard.type(' warm');
  const text = await driver.saved();
  expect(text).toContain('The beam. \\qty{20}{\\degreeCelsius} warm');
  expect(text).toContain('{article}\r\n\\usepackage{siunitx}\r\n');
  expect(text).not.toMatch(/[^\r]\n/);
  // An empty box leaves nothing behind.
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: /^Quantity with unit/ }).click();
  await page.keyboard.press('Escape');
  await box().waitFor({ state: 'detached' });
  expect(await page.locator('.cm-line', { hasText: 'warm' }).innerText()).toMatch(/warm$/);

  driver.write('main.tex', EMPTY.replace('The beam.', '\\input{part}'));
  await driver.compiled();
  await driver.open('part.tex');
  await driver.see('The part');
  await driver.compiled();
  await driver.typeAfter('The part', ' has 5 kg');
  await offer('5_kg').click();
  await driver.see(/Add \\usepackage\{siunitx\} in main\.tex/);
});
