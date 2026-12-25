/**
 * Tests creating a document from a template, and saving and printing its PDF.
 */

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string, title = '') =>
  `\\documentclass{article}\n${title}\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Answers the system's dialogs, which a test cannot click. Counts how often each one opens. */
async function answerDialogs(answers: {
  open?: string;
  save?: string;
  message?: number;
}): Promise<void> {
  await driver.app.evaluate(({ dialog }, given) => {
    const counts = { open: 0, save: 0, message: 0 };
    Object.assign(globalThis, { dialogCounts: counts });
    dialog.showOpenDialog = (async () => {
      counts.open++;
      return { canceled: !given.open, filePaths: given.open ? [given.open] : [] };
    }) as typeof dialog.showOpenDialog;
    dialog.showSaveDialog = (async () => {
      counts.save++;
      return { canceled: !given.save, filePath: given.save ?? '' };
    }) as typeof dialog.showSaveDialog;
    dialog.showMessageBox = (async () => {
      counts.message++;
      return { response: given.message ?? 0, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, answers);
}

const dialogCounts = () =>
  driver.app.evaluate(
    () => (globalThis as unknown as { dialogCounts: Record<string, number> }).dialogCounts,
  );

describe('a new document', () => {
  it('starts from a template, in a folder named after the title', async () => {
    driver = await AppDriver.launch({}, () => ({}));
    await driver.click('New document');
    const dialog = driver.page.getByRole('dialog', { name: 'New document' });
    await dialog.getByText('Tech memo').click();
    await dialog.getByLabel('Title').fill('Test 1: Beams & bars');
    await dialog.getByLabel('Author').fill('A. Student');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await driver.compiled();
    await driver.see('No problems found.');
    // The example text is there to be typed over, so it opens in the visual view.
    await driver.page.locator('.cm-visual').waitFor();

    const folder = path.join(driver.folder, 'Test 1 Beams & bars');
    const text = fs.readFileSync(path.join(folder, 'main.tex'), 'utf8');
    expect(text).toContain('\\title{Test 1: Beams \\& bars}');
    expect(text).toContain('\\author{A. Student}');
    expect(text).toContain('\\item[From:] A. Student');
    expect(text).toContain('\\item[Subject:] Test 1: Beams \\& bars');
    expect(driver.settings()).toMatchObject({ author: 'A. Student' });
  });

  it('can be a blank page, with the cursor on it', async () => {
    driver = await AppDriver.launch({}, () => ({}));
    await driver.click('New document');
    const dialog = driver.page.getByRole('dialog', { name: 'New document' });
    await dialog.getByText('Blank').click();
    await dialog.getByLabel('Title').fill('Notes');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await driver.compiled();
    await driver.see('No problems found.');
    expect(await driver.pdfInk()).toBe(0);

    // Without a click first.
    await driver.page.keyboard.type('My first words.');
    await driver.page.keyboard.press('Enter');
    await driver.page.keyboard.type('And more.');
    const file = path.join(driver.folder, 'Notes', 'main.tex');
    await expect
      .poll(() => fs.readFileSync(file, 'utf8'), { timeout: 10_000 })
      .toContain('\\begin{document}\nMy first words.\n\nAnd more.\n\\end{document}');
    await expect.poll(() => driver.pdfInk(), { timeout: 15_000 }).toBeGreaterThan(0);
    await driver.see('No problems found.');
  });

  it('gets the paper of the country, and then the one that was chosen last', async () => {
    driver = await AppDriver.launch({}, () => ({}));
    const { page } = driver;
    await driver.app.evaluate(({ app }) => {
      app.getLocaleCountryCode = () => 'US';
    });
    const dialog = page.getByRole('dialog', { name: 'New document' });
    const paper = dialog.getByLabel('Paper');
    /** Width of the page in the PDF, for a height of 1. */
    const shape = async () => {
      const box = (await page.locator('.pdf-page canvas').first().boundingBox())!;
      return box.width / box.height;
    };
    const create = async (title: string, template: string) => {
      await dialog.getByText(template).click();
      await dialog.getByLabel('Title').fill(title);
      await dialog.getByRole('button', { name: 'Create' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await driver.compiled();
    };

    await driver.click('New document');
    await expect.poll(() => paper.inputValue()).toBe('letterpaper');
    await create('First', 'Blank');
    await expect.poll(shape).toBeCloseTo(612 / 792, 2);
    // The settings of the document show the same paper.
    await page.locator('.v-chip', { hasText: 'Document settings' }).click();
    const panel = page.getByRole('region', { name: 'Document settings' });
    expect(await panel.getByLabel('Paper').inputValue()).toBe('letterpaper');
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+n');
    await paper.selectOption('A4 (210 × 297 mm)');
    await create('Second', 'Article');
    await expect.poll(shape).toBeCloseTo(595 / 842, 2);
    expect(driver.settings()).toMatchObject({ paper: 'a4paper' });

    await page.keyboard.press('Control+n');
    await expect.poll(() => paper.inputValue()).toBe('a4paper');
  });

  it("keeps a folder as the user's own template", async () => {
    driver = await AppDriver.start({ 'thesis.tex': doc('Course text', '\\title{Course}\n') });
    await answerDialogs({ open: path.join(driver.folder, 'project') });
    await driver.page.keyboard.press('Control+n');
    const dialog = driver.page.getByRole('dialog', { name: 'New document' });
    await dialog.getByRole('button', { name: 'Add your own template' }).click();
    await dialog.getByRole('radio', { name: 'project' }).waitFor({ state: 'attached' });
    // Its paper is the choice of the user already.
    const paper = dialog.getByLabel('Paper');
    expect(await paper.isDisabled()).toBe(true);
    expect(await paper.locator('option:checked').textContent()).toBe('As in the template');
    await dialog.getByLabel('Title').fill('Mine');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await driver.page.locator('.cm-visual').getByText('Course text').waitFor();
    const made = fs.readFileSync(path.join(driver.folder, 'Mine', 'thesis.tex'), 'utf8');
    expect(made).toContain('\\title{Mine}');
    expect(made).toContain('\\documentclass{article}');
  });
});

describe('the PDF', () => {
  it('is saved with the newest text, and the next click updates the same file', async () => {
    driver = await AppDriver.start({ 'main.tex': doc('Hello.') });
    const target = path.join(driver.folder, 'Report.pdf');
    await answerDialogs({ save: target });
    await driver.click('Save PDF');
    await driver.see('Saved as Report.pdf.');
    const first = fs.readFileSync(target);
    expect(first.subarray(0, 5).toString()).toBe('%PDF-');

    // Not compiled yet when the button is clicked.
    await driver.typeAfter('Hello', ' Much more text than before.');
    await driver.click('Save PDF');
    const compiled = path.join(driver.folder, 'project/.build/main.pdf');
    // Both at once, because the file is empty for a moment while it is written.
    await expect
      .poll(
        () => {
          const saved = fs.readFileSync(target);
          return !saved.equals(first) && saved.equals(fs.readFileSync(compiled));
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    expect(await dialogCounts()).toMatchObject({ save: 1, message: 0 });
  });

  it('asks before saving one that is older than the text', async () => {
    driver = await AppDriver.start({ 'main.tex': doc('Hello.') });
    const target = path.join(driver.folder, 'Report.pdf');
    await answerDialogs({ save: target, message: 0 });
    await driver.typeAfter('Hello', ' \\emphh x');
    await driver.click('Save PDF');
    await expect.poll(dialogCounts, { timeout: 20_000 }).toMatchObject({ message: 1, save: 0 });
    expect(fs.existsSync(target)).toBe(false);
  });

  it('prints every page and nothing else', async () => {
    driver = await AppDriver.start({ 'main.tex': doc('One\\newpage Two\\newpage Three') });
    // In place of the system's print window, makes a PDF of what the printer would get.
    await driver.page.evaluate(() => {
      window.print = () => {
        const printed = document.querySelector('.print-pages')!.cloneNode(true) as HTMLElement;
        // The pictures are gone after printing, so the copy keeps them in another form.
        for (const image of printed.querySelectorAll('img')) {
          const canvas = document.createElement('canvas');
          const original = document.querySelector<HTMLImageElement>(`img[src="${image.src}"]`)!;
          canvas.width = original.naturalWidth;
          canvas.height = original.naturalHeight;
          canvas.getContext('2d')!.drawImage(original, 0, 0);
          image.src = canvas.toDataURL();
        }
        const printStyle = document.head.lastElementChild!.cloneNode(true);
        Object.assign(window, { printed, printStyle });
      };
    });
    await driver.page.keyboard.press('Control+p');
    await driver.page.waitForFunction(() => 'printed' in window);
    const sizes = await driver.page.evaluate(() => {
      const { printed, printStyle } = window as unknown as Record<string, HTMLElement>;
      document.head.append(printStyle!);
      document.body.append(printed!);
      return [...printed!.children].map((page) => (page as HTMLElement).style.width);
    });
    expect(sizes).toHaveLength(3);
    const pdf = await driver.app.evaluate(async ({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents;
      return (await contents.printToPDF({ preferCSSPageSize: true })).toString('latin1');
    });
    expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(3);
  });
});
