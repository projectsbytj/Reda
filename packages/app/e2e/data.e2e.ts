/** Tests tables and plots from data files. The real file window cannot be tested. */

import { afterEach, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = '\\documentclass{article}\n\\begin{document}\nSome text.\n\\end{document}\n';
const CSV = 'Time (s);Force (kN);Name\n0;1,5;a\n1;2,5;b\n2;2;c\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Drops a data file on the text, as from a folder. */
async function drop(name: string, content: string): Promise<void> {
  const data = await driver.page.evaluateHandle(
    ([file, text]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text!], file!));
      return transfer;
    },
    [name, content],
  );
  await driver.page.locator('.cm-line', { hasText: 'Some text' }).dispatchEvent('drop', {
    dataTransfer: data,
  });
}

it('makes a plot that follows its file', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT });
  await driver.view('Visual');
  const { page } = driver;
  const before = await driver.pdfInk();
  await drop('My run.csv', CSV);
  const dialog = page.getByRole('dialog', { name: 'My run.csv' });
  await dialog.getByRole('img', { name: 'Preview of the plot' }).waitFor();
  expect(await dialog.getByLabel('Vertical label').inputValue()).toBe('Force (kN)');
  await dialog.getByLabel('Caption').fill('The force');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await driver.see('Plot: The force');
  await vi.waitFor(async () => expect(await driver.pdfInk()).toBeGreaterThan(before * 2), 40_000);
  await driver.see('No problems found.');
  expect(driver.read('data/my-run.csv')).toBe(CSV);

  const ink = await driver.pdfInk();
  driver.write('data/my-run.csv', `${CSV}3;200;d\n`);
  await vi.waitFor(async () => expect(await driver.pdfInk()).not.toBe(ink), 30_000);
});

it('makes a table, and shows what changes when the file changes', async () => {
  driver = await AppDriver.start({ 'main.tex': TEXT });
  await driver.view('Visual');
  const { page } = driver;
  await drop('run.csv', CSV);
  const dialog = page.getByRole('dialog', { name: 'run.csv' });
  await dialog.getByRole('button', { name: 'Table' }).click();
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await vi.waitFor(() => expect(driver.read('main.tex')).toContain('0 & 1,5 & a'), 10_000);

  const bar = page.getByRole('region', { name: 'Table update' });
  driver.write('data/run.csv', CSV.replace('2,5', '2,6'));
  await bar.getByText('Row 2, Force (kN): 2,5 → 2,6').waitFor();
  await bar.getByRole('button', { name: 'Update table' }).click();
  await bar.waitFor({ state: 'detached' });
  await vi.waitFor(() => expect(driver.read('main.tex')).toContain('1 & 2,6 & b'), 10_000);

  driver.write('data/run.csv', CSV);
  await bar.getByRole('button', { name: 'Keep as it is' }).click();
  await bar.waitFor({ state: 'detached' });
  expect(driver.read('main.tex')).toContain('1 & 2,6 & b');
  await driver.see('No problems found.');
});
