/** Tests a document with several versions. The real folder window is replaced. */

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\title{My report}
\begin{document}
Every version has this line.

A long paragraph with many more words, which only the full version needs to have.

\input{part}
\end{document}
`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

it('makes two versions from one text', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT, 'part.tex': 'A part at the end.\n' });
  const { page } = driver;
  await driver.view('Visual');
  await page.getByRole('button', { name: 'Document settings', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Versions' });
  for (const name of ['Full', 'Short']) {
    await panel.getByLabel('New version').fill(name);
    await panel.getByRole('button', { name: 'Add' }).click();
    await panel.getByRole('button', { name: `Remove the version ${name}` }).waitFor();
  }
  await page.keyboard.press('Escape');

  await page.locator('.cm-line', { hasText: 'A long paragraph' }).click({ clickCount: 3 });
  await page.getByRole('button', { name: 'Only in one version' }).click();
  await page.getByRole('button', { name: 'Only in Full' }).click();
  await page.locator('.version-lines', { hasText: 'A long paragraph' }).waitFor();
  await vi.waitFor(
    () => expect(driver.read('main.tex')).toContain('\\ifversion{Full}\nA long paragraph'),
    10_000,
  );
  await driver.see('No problems found.');
  await driver.see('25 words');

  // The menu above the PDF, also while another file of the document is open.
  const full = await driver.pdfInk();
  await page.getByLabel('Version', { exact: true }).selectOption('Short');
  await vi.waitFor(async () => expect(await driver.pdfInk()).toBeLessThan(full * 0.8), 15_000);
  await page.locator('.version-off', { hasText: 'A long paragraph' }).waitFor();
  await driver.see('10 words');
  await page.getByTitle('part.tex').click();
  await driver.see('A part at the end.');
  await page.getByLabel('Version', { exact: true }).selectOption('Full');
  await vi.waitFor(() => expect(driver.read('main.tex')).toContain('{Full}\n\\Expl'), 10_000);

  await driver.app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, driver.project);
  await page.getByRole('button', { name: 'More for this PDF' }).click();
  await page.getByRole('button', { name: 'Save every version' }).click();
  await driver.see('Saved My report - Full.pdf and My report - Short.pdf.');
  const sizes = ['Full', 'Short'].map(
    (name) => fs.statSync(path.join(driver.project, `My report - ${name}.pdf`)).size,
  );
  expect(sizes[0]).toBeGreaterThan(sizes[1]!);
});
