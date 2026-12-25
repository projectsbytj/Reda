/**
 * Tests that characters such as ≤ and σ reach the PDF, in the complete app.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string, settings = '') =>
  `\\documentclass{article}\n\\usepackage{booktabs}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Starts the app in the visual view. */
async function start(text: string): Promise<AppDriver> {
  driver = await AppDriver.start({ 'main.tex': text });
  await driver.view('Visual');
  return driver;
}

it('writes commands for typed characters, and typing goes on as usual', async () => {
  const app = await start(doc('Start\n\n\\section{Title}\n\nEnd'));
  const { page } = app;
  const { keyboard } = page;
  await app.typeAfter('Start', ' if σ ≤ 5 ± 1');
  // The small formula is there at once, with the cursor behind it.
  expect(await page.locator('.cm-line .v-formula').count()).toBe(2);
  await keyboard.type(' or σ');
  await keyboard.press('Backspace');
  await keyboard.type('εx');
  await page.locator('.cm-line', { hasText: 'Title' }).click();
  await keyboard.press('End');
  await keyboard.press('ArrowLeft'); // the end of the heading itself
  await keyboard.type(' of σ');
  expect(await app.saved()).toBe(
    doc(
      'Start if $\\sigma$ $\\leq$ 5 ± 1 or $\\varepsilon$x\n\n\\section{Title of $\\sigma$}\n\nEnd',
    ),
  );
  await app.see('No problems found.');

  // A pasted text is one step, together with its commands.
  await app.typeAfter('End', ' ');
  await app.pasteText('10⁻⁶ ≤ x and ℝ → 1');
  const pasted = 'End 10$^{-6}$ $\\leq$ x and $\\mathbb{R}$ → 1\n';
  const saved = await app.saved();
  expect(saved).toContain(pasted);
  expect(saved).toContain('\\usepackage{amssymb}\n');
  await app.see('No problems found.');
  await keyboard.press('Control+z');
  const undone = await app.saved();
  expect(undone).toContain('\nEnd \n');
  expect(undone).not.toContain('amssymb');
});

it('works in cells, captions, equations and opened code', async () => {
  const table =
    '\\begin{table}[htbp]\n  \\centering\n  \\caption{Loads}\n  \\begin{tabular}{ll}\n    \\toprule\n    one & two \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}';
  const app = await start(doc(`Text\\footnote{Note}\n\n${table}\n\nSee $a$`));
  const { page } = app;
  const { keyboard } = page;
  await page.getByRole('cell', { name: 'one' }).click();
  const cell = page.getByRole('textbox', { name: 'Row 1, column 1' });
  await cell.press('End');
  await keyboard.type(' ≤ σ');
  expect(await cell.inputValue()).toBe('one ≤ σ');
  // It is still shown as text when the cell is opened again.
  await keyboard.press('Tab');
  await page.getByRole('textbox', { name: 'Row 1, column 2' }).waitFor();
  await keyboard.press('Shift+Tab');
  await cell.waitFor();
  expect(await cell.inputValue()).toBe('one ≤ σ');
  await keyboard.press('Escape');
  await app.typeAfter('Loads', ' ≥ 5');

  await page.locator('.v-formula').last().click();
  await page.locator('math-field').waitFor();
  await page.waitForFunction(() => document.activeElement?.localName === 'math-field');
  await keyboard.press('End');
  await keyboard.type('≤σ');
  await keyboard.press('Enter');
  await page.locator('math-field').waitFor({ state: 'detached' });

  await page.locator('.v-chip', { hasText: 'note' }).click();
  await page.locator('.v-code').first().waitFor();
  await keyboard.type('σ $σ ≤ x$ ');
  await keyboard.press('Escape');

  const text = await app.saved();
  expect(text).toContain('one $\\leq$ $\\sigma$ & two');
  expect(text).toContain('\\caption{Loads $\\geq$ 5}');
  expect(text).toMatch(/See \$a\\leq? ?\\sigma\$/);
  expect(text).toContain('\\footnote{$\\sigma$ $\\sigma \\leq x$ Note}');
  await app.see('No problems found.');
});

it('waits for an input method, such as the emoji panel, before it writes the command', async () => {
  const app = await start(doc('Start'));
  const { page } = app;
  await app.typeAfter('Start', ' a ');
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: '≤', selectionStart: 1, selectionEnd: 1 });
  await session.send('Input.insertText', { text: '≤' });
  await page.locator('.cm-line .v-formula').waitFor();
  await page.keyboard.type(' b');
  expect(await app.saved()).toBe(doc('Start a $\\leq$ b'));
});

it('leaves the code view as typed, and shows where characters are missing', async () => {
  driver = await AppDriver.start({ 'main.tex': doc('Start\n\n% ≤\nIf $x$ is small') });
  const { page } = driver;
  await driver.typeAfter('small', ' and x ≤ 5');
  expect(await driver.saved()).toBe(doc('Start\n\n% ≤\nIf $x$ is small and x ≤ 5'));
  const problems = page.getByRole('region', { name: 'Problems' }).getByRole('listitem');
  await problems.getByText('main.tex, line 7').waitFor();
  expect(await problems.count()).toBe(1);

  // The check lists it first, and it cannot be ignored.
  await driver.click('Check document');
  const panel = page.getByRole('region', { name: 'Check before handing in' });
  const first = panel.getByRole('listitem').first();
  await first.getByText('is missing in the PDF').waitFor();
  expect(await first.getByRole('button', { name: 'Ignore' }).count()).toBe(0);
  await first.getByRole('button', { name: 'Replace with $\\leq$' }).click();
  await panel.getByText('Ready to hand in').waitFor();
  expect(driver.read('main.tex')).toBe(doc('Start\n\n% ≤\nIf $x$ is small and x $\\leq$ 5'));
});
