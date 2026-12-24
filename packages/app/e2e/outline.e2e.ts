/**
 * Tests the outline and the word count in the complete app.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const FILES = {
  'main.tex': [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{First \\textbf{part}}',
    'Four words are here.',
    '\\subsection{Detail}',
    `${'Text. '.repeat(20)}\n\n`.repeat(20),
    '\\input{end}',
    '\\end{document}',
  ].join('\n'),
  'end.tex': '\\section{Last}\nDone.\n',
};

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

it('lists the headings of all files, counts words and keeps a limit', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.compiled();
  await driver.view('Visual');
  const outline = page.getByRole('navigation', { name: 'Outline' });
  await expect
    .poll(() => outline.getByRole('button').allTextContents())
    .toEqual(['1First part', '1.1Detail', '2Last']);
  // The heading, four words, "Detail", 400 times "Text", and "Last" and "Done".
  const count = page.getByRole('contentinfo').getByRole('button', { name: /words/ });
  await expect.poll(() => count.textContent()).toBe('409 words');

  await page.locator('.cm-line', { hasText: 'Four words' }).click({ clickCount: 3 });
  await expect.poll(() => count.textContent()).toBe('4 selected, 409 words');
  await driver.typeAfter('Four words', ' Two more');
  await expect.poll(() => count.textContent()).toBe('411 words');

  await count.click();
  await page.getByLabel('Limit', { exact: true }).last().selectOption('Words');
  await page.getByLabel('Most words').fill('400');
  await page.keyboard.press('Enter');
  await expect.poll(() => count.textContent()).toBe('411 of 400 words');

  await outline.getByRole('button', { name: 'Last' }).click();
  await page.locator('.cm-line', { hasText: 'Done.' }).waitFor();
  await expect.poll(() => count.textContent()).toBe('411 of 400 words');
  await outline.getByRole('button', { name: 'Detail' }).click();
  await page.locator('.cm-line', { hasText: 'Two more' }).waitFor();
  await page.keyboard.type('New ');
  expect(await driver.saved()).toContain('\\subsection{New Detail}');
  await outline.getByRole('button', { name: 'New Detail' }).waitFor();

  await count.click();
  await page.getByLabel('Limit', { exact: true }).last().selectOption('Pages');
  await page.getByLabel('Most pages').fill('9');
  await page.keyboard.press('Enter');
  await expect.poll(() => count.textContent()).toMatch(/^412 words, 2 of 9 pages$/);
  await expect
    .poll(() => Object.values(Object(driver.settings()['documents'])))
    .toEqual([{ limit: { unit: 'pages', value: 9 }, ignored: [] }]);
});
