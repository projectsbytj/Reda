/** Tests program code from files in the real app: adding, showing and changing it. */

import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string, settings = '') =>
  `\\documentclass{article}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;
const lines = (count: number, start = 'x') =>
  Array.from({ length: count }, (_, index) => `${start}${index + 1} = ${index + 1};`).join('\n');
const LISTING =
  '\\lstinputlisting[language=Matlab, caption={The beam}, label=lst:beam]{code/beam.m}';
const PACKAGE = '\\usepackage{listings}\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

async function start(files: Record<string, string | Uint8Array>): Promise<AppDriver['page']> {
  driver = await AppDriver.start(files);
  await driver.view('Visual');
  return driver.page;
}

const card = (index = 0) => driver.page.locator('.v-listing-card').nth(index);
const bar = () => driver.page.getByRole('toolbar', { name: 'Program code' });
const waitForFile = (file: string, text: string) =>
  vi.waitFor(() => expect(driver.read(file)).toContain(text), 10_000);
/** Takes a picture for a person to look at, if a folder for it is given. */
const picture = async (name: string) => {
  const folder = process.env['REDA_LOGS'];
  if (folder) await driver.page.screenshot({ path: path.join(folder, `listings-${name}.png`) });
};

/** Drops a file on the text, as from a folder. */
async function drop(name: string, content: number[] | string): Promise<void> {
  const data = await driver.page.evaluateHandle(
    ([file, parts]) => {
      const transfer = new DataTransfer();
      const part = typeof parts === 'string' ? parts : Uint8Array.from(parts!);
      transfer.items.add(new File([part], file as string));
      return transfer;
    },
    [name, content] as const,
  );
  await driver.page.locator('.cm-line', { hasText: 'Some text' }).dispatchEvent('drop', {
    dataTransfer: data,
  });
}

describe('adding program code', () => {
  it('copies a dropped file, and the PDF follows the copy', async () => {
    const page = await start({ 'main.tex': doc('Some text.') });
    const code = `% Stress σ in a beam, 5 kΩ – 20 °C\nfunction y = Beam_1(x)\n${lines(20)}\n`;
    await drop('Beam_1.m', code);
    await card().getByText('function y = Beam_1(x)').waitFor();
    await page.keyboard.type('The beam [1], 50 %');
    await driver.see('Beam_1.m was copied to code/Beam_1.m. The PDF uses this copy');
    expect(driver.read('code/Beam_1.m')).toBe(code);
    const text = await driver.saved();
    expect(text).toContain(
      '\n\n\\lstinputlisting[language=Matlab, caption={The beam {[}1{]}, 50 \\%}, label=lst:Beam_1]{code/Beam_1.m}\n',
    );
    expect(text).toContain('\\usepackage{listings}\n\\lstset{basicstyle=\\ttfamily\\small');
    expect(text).toContain('SelectCharTable');
    await driver.see('No problems found.');
    await page.locator('.v-number', { hasText: 'Listing 1:' }).waitFor();
    await card().getByText('22 lines').waitFor();
    await card().getByText('10 more lines in the PDF').waitFor();
    await picture('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await picture('dark');
    await page.emulateMedia({ colorScheme: 'light' });

    const ink = await driver.pdfInk();
    driver.write('code/Beam_1.m', '% Short now\n');
    await card().getByText('% Short now').waitFor();
    await vi.waitFor(async () => expect(await driver.pdfInk()).toBeLessThan(ink), 30_000);
  });

  it('uses a file in the project where it is, from the menu', async () => {
    const page = await start({
      'main.tex': doc('Some text.', PACKAGE),
      'src/run it.py': 'print(1)\n',
    });
    await page.locator('.cm-line', { hasText: 'Some text' }).click();
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /^Program code/ }).click();
    await (await choosing).setFiles(path.join(driver.project, 'src', 'run it.py'));
    await card().getByText('print(1)').waitFor();
    await page.keyboard.type('Run');
    const text = await driver.saved();
    expect(text).toContain('caption={Run}, label=lst:run-it]{src/run it.py}');
    expect(text).not.toContain('SelectCharTable');
    await driver.see('No problems found.');
  });

  it('changes an old file to UTF-8, and explains what an included file needs', async () => {
    const page = await start({
      'main.tex': doc('\\input{part}').replaceAll('\n', '\r\n'),
      'part.tex': 'Some text.\r\n\r\nMore.\r\n',
    });
    await driver.open('part.tex');
    await page.locator('.cm-line', { hasText: 'Some text' }).waitFor();
    // "% 3 µm" in Windows-1252
    await drop('old.m', [0x25, 0x20, 0x33, 0x20, 0xb5, 0x6d, 0x0a]);
    await card().getByText('% 3 µm').waitFor();
    await driver.see(/saved as UTF-8.*Add \\usepackage\{listings\} in main\.tex/);
    expect(driver.read('code/old.m')).toBe('% 3 µm\n');
    await waitForFile(
      'part.tex',
      'Some text.\r\n\r\n\\lstinputlisting[language=Matlab, caption={}, label=lst:old]{code/old.m}\r\n\r\nMore.\r\n',
    );
    await driver.see('`\\lstinputlisting` needs the `listings` package'.replaceAll('`', ''));
  });
});

describe('the card of program code', () => {
  const files = { 'main.tex': doc(`Text.\n\n${LISTING}`, PACKAGE), 'code/beam.m': lines(40) };

  it('shows only some lines, with one undo step each', async () => {
    const page = await start(files);
    await card().getByText('40 lines').waitFor();
    await card().click();
    await bar().getByRole('textbox', { name: 'First line' }).fill('5');
    await bar().getByRole('textbox', { name: 'Last line' }).click();
    await page.keyboard.type('8');
    await page.keyboard.press('Enter');
    const range = 'label=lst:beam, firstline=5, firstnumber=5, lastline=8]{code/beam.m}';
    await vi.waitFor(async () => {
      await page.keyboard.press('Control+s');
      expect(driver.read('main.tex')).toContain(range);
    }, 10_000);
    await card().getByText('Lines 5–8 of 40').waitFor();
    expect(await card().locator('.v-listing-number').allInnerTexts()).toEqual(['5', '6', '7', '8']);
    expect(await card().locator('.v-listing-code').first().innerText()).toBe('x5 = 5;');
    await picture('controls');

    await bar().getByRole('button', { name: 'All lines' }).click();
    await waitForFile('main.tex', LISTING);
    await page.keyboard.press('Control+z');
    await waitForFile('main.tex', range);
  });

  it('is deleted with a key, and undo brings it back', async () => {
    const page = await start(files);
    await card().click();
    await page.keyboard.press('Delete');
    await card().waitFor({ state: 'detached' });
    await page.keyboard.press('Control+z');
    await card().getByText('x1 = 1;').waitFor();
    expect(await driver.saved()).toBe(files['main.tex']);
    await card().click();
    await bar().getByRole('button', { name: 'Remove' }).click();
    await card().waitFor({ state: 'detached' });
    expect(driver.read('code/beam.m')).toBe(lines(40));
  });

  it('asks for a file that is missing, and shows another one', async () => {
    const page = await start({ 'main.tex': files['main.tex'], 'other.py': 'print(2)' });
    await driver.see('code/beam.m was not found.');
    await driver.see('The file code/beam.m with program code was not found');
    const choosing = page.waitForEvent('filechooser');
    await card().getByRole('button', { name: 'Find file' }).click();
    await (await choosing).setFiles(path.join(driver.project, 'other.py'));
    await card().getByText('print(2)').waitFor();
    await waitForFile(
      'main.tex',
      '\\lstinputlisting[language=Python, caption={The beam}, label=lst:beam]{other.py}',
    );
    await driver.see('No problems found.');
  });

  it('gets a caption, and references with the number of the PDF', async () => {
    const page = await start({
      'main.tex': doc(`See\n\n${LISTING}\n\n\\lstinputlisting[frame=none]{code/beam.m}`, PACKAGE),
      'code/beam.m': lines(3),
    });
    await page.getByRole('button', { name: 'Add caption' }).click();
    await page.keyboard.type('Again');
    await page.locator('.v-number', { hasText: 'Listing 2:' }).waitFor();
    await driver.typeAfter('See', ' ');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('button', { name: /^Reference/ }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('again');
    await page.keyboard.press('Enter');
    await page.locator('.v-reference', { hasText: '2' }).waitFor();
    const text = await driver.saved();
    expect(text).toContain('See Listing~\\ref{lst:again}\n');
    expect(text).toContain('\\lstinputlisting[frame=none, caption={Again}, label=lst:again]{');
    await driver.see('No problems found.');
  });
});

it('repairs characters at the wrong place, and keeps the code in the history', async () => {
  const page = await start({
    'main.tex': doc(`Text.\n\n${LISTING}`, PACKAGE),
    'code/beam.m': '% 5 kΩ – ok\n',
  });
  await driver.see('Some characters of code/beam.m are at the wrong place in the PDF');
  await driver.click('Add the settings for them');
  await driver.see('No problems found.');
  expect(await driver.saved()).toContain('SelectCharTable');

  await page.keyboard.press('Control+Shift+H');
  await page.getByLabel('Name of the version').fill('First');
  await page.keyboard.press('Enter');
  await driver.see('Nothing has changed since this version.');
  await page.keyboard.press('Escape');
  driver.write('code/beam.m', 'other');
  await card().getByText('other').waitFor();
  await page.keyboard.press('Control+Shift+H');
  await page.getByRole('button', { name: 'First' }).first().click();
  await driver.click('Restore this version');
  await vi.waitFor(() => expect(driver.read('code/beam.m')).toBe('% 5 kΩ – ok\n'), 10_000);
});
