/**
 * Tests the check before handing in, in the complete app.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';
import { png } from './png.ts';

const TEXT = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
This is the the start. TODO write more.

\begin{figure}[htbp]
  \centering
  \includegraphics[width=0.8\linewidth]{a.png}
  \caption{A beam}
\end{figure}
\end{document}
`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

it('finds what should not be handed in, and remembers what is ignored', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT, 'a.png': png(60, 30, 0) });
  const { page } = driver;
  await driver.compiled();
  await driver.click('Check document');
  const panel = page.getByRole('region', { name: 'Check before handing in' });
  await panel.getByText('4 things to look at').waitFor();
  const problems = panel.getByRole('listitem');
  expect(await problems.locator('button:first-child .font-medium').allTextContents()).toEqual([
    // On one line, notes come before repeated words.
    'TODO is still in the text',
    'the is written twice',
    'Figure 1 is not mentioned in the text',
    // 60 dots in 0.8 of a line of 345 points, which is 3.8 inches.
    'a.png prints at 16 dots per inch',
  ]);

  await panel.getByRole('button', { name: 'Remove one' }).click();
  await panel.getByText('3 things to look at').waitFor();
  await problems.filter({ hasText: 'a.png' }).getByRole('button', { name: 'Ignore' }).click();
  await panel.getByText('2 things to look at').waitFor();
  await problems.filter({ hasText: 'TODO' }).getByRole('button').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('See Figure~\\ref{fig:beam}.');
  await driver.typeAfter('\\caption', '\\label{fig:beam}');
  await panel.getByText('Ready to hand in').waitFor();
  await panel.getByRole('button', { name: 'Save PDF as' }).waitFor();
  expect(driver.read('main.tex')).toContain('See Figure~\\ref{fig:beam}.\n');

  await panel.getByRole('button', { name: 'Show 1 ignored' }).click();
  await problems.filter({ hasText: 'a.png' }).waitFor();
  await panel.getByRole('button', { name: 'Close the check' }).click();
  await driver.see('No problems found.');
});
