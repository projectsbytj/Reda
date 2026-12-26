/** Tests notes: their cards beside the text, the list of all notes, and the PDF with notes. */

import fs from 'node:fs';
import path from 'node:path';
import { PDFiumLibrary } from '@hyzyla/pdfium/inline';
import { afterEach, expect, it, vi } from 'vitest';
import {
  answerNoteInFile,
  ASSISTANT_AUTHOR,
  listNotes,
  replaceText,
  ReviewStore,
} from '@reda/core';
import { AppDriver } from './appDriver.ts';

const TEXT = String.raw`\documentclass{article}
\begin{document}
\section{Start}

The small load bends the beam.

The second paragraph is here.

\begin{tabular}{ll}
  one & two \\
  three & four \\
\end{tabular}

\input{part}
\end{document}
`;
const FILES = { 'main.tex': TEXT, 'part.tex': 'A part\r\nwith words.\r\n' };

let driver: AppDriver;

/** The text of a PDF, with every space and line break as one space. */
async function readPdf(file: string): Promise<string> {
  const library = await PDFiumLibrary.init({ disableBase64Warning: true });
  const pdf = await library.loadDocument(fs.readFileSync(file));
  const text = [...pdf.pages()].map((page) => page.getText()).join('\n');
  pdf.destroy();
  library.destroy();
  return text.replace(/\s+/g, ' ');
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const cards = () => driver.page.locator('.v-note');
const field = (index = 0) => cards().nth(index).getByRole('textbox', { name: 'Note' });
const panel = () => driver.page.getByRole('region', { name: 'Notes' });
const waitForFile = (file: string, text: string) =>
  vi.waitFor(() => expect(driver.read(file)).toContain(text), 8000);
/** Takes a picture for a person to look at, if a folder for it is given. */
const picture = async (name: string) => {
  const folder = process.env['REDA_LOGS'];
  if (folder) await driver.page.screenshot({ path: path.join(folder, `notes-${name}.png`) });
};

/** Selects words of the text with the mouse. */
async function selectWords(words: string): Promise<void> {
  const box = await driver.page.evaluate((text) => {
    const walker = document.createTreeWalker(
      document.querySelector('.cm-content')!,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1;
      if (at === -1 || !node.parentElement?.closest('.cm-line')) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, y: top + height / 2 };
    }
    throw new Error(`"${text}" is not on the page`);
  }, words);
  const { mouse } = driver.page;
  await mouse.move(box.left + 0.5, box.y);
  await mouse.down();
  await mouse.move(box.right + 0.5, box.y, { steps: 4 });
  await mouse.up();
}

it('writes a note on the selected words, below the text and beside it', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.view('Visual');
  await selectWords('bends the beam');
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await expect
    .poll(() => field().evaluate((element) => element === document.activeElement))
    .toBe(true);
  await page.keyboard.type('Is 100 % right?');
  await page.keyboard.press('Enter');
  await page.keyboard.type('And \\why?');
  const written =
    '\n% Note by You on "bends the beam"\n% | Is 100 % right?\n% | And \\why?\nThe small load bends the beam.\n';
  await waitForFile('main.tex', written);
  expect(await page.locator('.v-note-words').allTextContents()).toEqual(['bends the beam']);
  // The comment itself is not in the text.
  const drawn = () => page.locator('.cm-line').allTextContents();
  expect((await drawn()).filter((line) => line.includes('%'))).toEqual([]);
  const word = await page.locator('.v-note-words').boundingBox();
  const card = await cards().boundingBox();
  expect(card!.y).toBeGreaterThan(word!.y + word!.height - 1);
  await picture('below');

  // Escape goes back to the text, and typing there leaves the note alone.
  await page.keyboard.press('Escape');
  await driver.typeAfter('The small load', ' It is long.');
  await waitForFile('main.tex', `${written.trimEnd()} It is long.\n`);

  // With enough room, the card is beside the text.
  await driver.resize(1800, 900);
  const handle = page.locator('[role=separator]').last();
  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 300);
  await page.mouse.down();
  await page.mouse.move(grip.x + 450, grip.y + 300, { steps: 5 });
  await page.mouse.up();
  await page.locator('.cm-notes-beside').waitFor();
  const beside = (await cards().boundingBox())!;
  const line = (await page.locator('.cm-line', { hasText: 'The small' }).boundingBox())!;
  expect(beside.x).toBeGreaterThanOrEqual(line.x + line.width);
  expect(Math.abs(beside.y - line.y)).toBeLessThan(12);
  await page.emulateMedia({ colorScheme: 'dark' });
  await picture('beside-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await picture('beside');

  // The words lead to the card, and the card to the words.
  await page.locator('.v-note-words').click();
  await page.locator('.v-note-active .v-note').waitFor();
  await page.locator('.cm-line', { hasText: 'second paragraph' }).click();
  expect(await page.locator('.v-note-active').count()).toBe(0);
  await page
    .locator('.v-note-head')
    .first()
    .click({ position: { x: 5, y: 5 } });
  await page.locator('.v-note-active .v-note').waitFor();

  // Done removes it, and Ctrl+Z brings it back.
  await page.getByRole('button', { name: 'Done' }).click();
  await vi.waitFor(() => expect(driver.read('main.tex')).not.toContain('Note by'), 8000);
  expect(await cards().count()).toBe(0);
  await page.keyboard.press('Control+z');
  await cards().waitFor();
  await waitForFile('main.tex', '% Note by You on "bends the beam"');
});

it('keeps notes with their text, and says when one is deleted', async () => {
  driver = await AppDriver.start({
    ...FILES,
    'main.tex': TEXT.replace('The second', '% Note by Ann on "second"\n% | Why?\nThe second'),
  });
  const { page } = driver;
  await driver.view('Visual');
  await cards().waitFor();
  const paragraph = page.locator('.cm-line', { hasText: 'The second' });
  // Enter before the paragraph, and joining it with the one above.
  await paragraph.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await waitForFile(
    'main.tex',
    '% Note by Ann on "second"\n% | Why?\nThe small load bends the beam.The second',
  );
  await page.keyboard.press('Enter');
  await waitForFile('main.tex', 'beam.\n\n% Note by Ann on "second"\n% | Why?\nThe second');

  // Deleted with its text, and back with one Ctrl+Z.
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Delete');
  await driver.see('A note was deleted with its text.');
  await vi.waitFor(() => expect(driver.read('main.tex')).not.toContain('Note by'), 8000);
  await page.keyboard.press('Control+z');
  await waitForFile('main.tex', '% | Why?\nThe second paragraph is here.');

  // Cut and pasted somewhere else, it moves along.
  await driver.app.evaluate(({ clipboard }) => clipboard.clear());
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Control+x');
  await vi.waitFor(() => expect(driver.read('main.tex')).not.toContain('Note by'), 8000);
  await page.locator('.cm-line', { hasText: 'The small' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await waitForFile(
    'main.tex',
    'beam.\n\n% Note by Ann on "second"\n% | Why?\nThe second paragraph is here.\n',
  );

  // Changed words keep the note, and the card says so.
  await selectWords('second');
  await page.keyboard.type('next');
  await cards().getByText('The text has changed. It was: second').waitFor();

  // In the code, Enter goes on with the note.
  await driver.view('Code');
  expect(await page.locator('.cm-note-line').count()).toBe(2);
  await driver.typeAfter('% | Why?', '\nMore');
  await waitForFile('main.tex', '% | Why?\n% | More\n');
});

it('writes a note on a cell and on a whole paragraph', async () => {
  driver = await AppDriver.start(FILES);
  const { page } = driver;
  await driver.view('Visual');
  await page.locator('.v-table td', { hasText: 'four' }).click();
  await page.locator('.v-table input').waitFor();
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await field().waitFor();
  await page.keyboard.type('Four?');
  await waitForFile('main.tex', '% Note by You on "four"\n% | Four?\n\\begin{tabular}');
  await cards().getByText('four', { exact: true }).waitFor();

  await page.locator('.cm-line', { hasText: 'The second' }).click();
  await page.keyboard.press('Control+Shift+n');
  await expect.poll(() => cards().count()).toBe(2);
  // An empty note goes away again.
  await page.keyboard.press('Escape');
  await expect.poll(() => cards().count()).toBe(1);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('note');
  await page.keyboard.press('Enter');
  await page.locator('.v-note textarea:focus').waitFor();
  expect(await cards().count()).toBe(2);
  await page.keyboard.type('All of it');
  await waitForFile('main.tex', '% Note by You\n% | All of it\nThe second');

  // The Insert menu does the same with selected words.
  await selectWords('small load');
  await page.getByRole('button', { name: /^Insert/ }).click();
  await page.getByRole('button', { name: /^Note.*never in the PDF/ }).click();
  await page.locator('.v-note textarea:focus').waitFor();
  await page.keyboard.type('Which?');
  await waitForFile('main.tex', '% Note by You on "small load"\n% | Which?\nThe small');
  await picture('cell');
});

it('takes the note of a picture along when the picture is cut', async () => {
  const figure = String.raw`\begin{figure}
  \includegraphics{plot.png}
  \caption{A plot}
\end{figure}`;
  driver = await AppDriver.start({
    ...FILES,
    'main.tex': TEXT.replace(
      'The second',
      () => `% Note by You\n% | Newer data?\n${figure}\n\nThe second`,
    ),
  });
  const { page } = driver;
  await driver.view('Visual');
  await page.locator('.v-picture').first().click();
  await page.keyboard.press('Control+x');
  await vi.waitFor(() => expect(driver.read('main.tex')).not.toContain('figure'), 8000);
  expect(driver.read('main.tex')).not.toContain('Note by');
  expect(await page.getByText('A note was deleted').count()).toBe(0);
  await driver.typeAfter('The second paragraph is here.', '\n');
  await page.keyboard.press('Control+v');
  await waitForFile('main.tex', `is here.\n\n% Note by You\n% | Newer data?\n${figure}\n`);
});

it('lists all notes, shows answers of an assistant, and saves a PDF for a reader', async () => {
  driver = await AppDriver.start(FILES);
  const { page, project } = driver;
  await driver.open('part.tex');
  await driver.view('Visual');
  await driver.compiled();
  await page.getByRole('button', { name: 'All notes (0)' }).click();
  await panel().getByRole('textbox', { name: 'Your name' }).fill('Tom');
  await selectWords('A part');
  await page.keyboard.press('Control+Shift+n');
  await field().waitFor();
  await page.keyboard.type('make this shorter');
  await waitForFile('part.tex', '% Note by Tom on "A part"\r\n% | make this shorter\r\nA part\r\n');
  expect(driver.settings()['noteName']).toBe('Tom');

  await driver.open('main.tex');
  await driver.compiled();
  await selectWords('small load');
  await page.keyboard.press('Control+Shift+n');
  await field().waitFor();
  await page.keyboard.type('Which one?');
  await panel()
    .getByRole('button', { name: /Which one/ })
    .waitFor();
  // The other file is known again after its text was read.
  await expect.poll(() => panel().getByRole('listitem').count()).toBe(2);
  await waitForFile('main.tex', 'Which one?');
  await driver.compiled();

  // An assistant changes the text and answers. Only the text is something to decide about.
  const review = new ReviewStore(project);
  await replaceText(project, 'main.tex', 'small load', 'load', (text, edit) =>
    review.addEdit('main.tex', text, edit),
  );
  const [first] = await listNotes(project, 'main.tex');
  const answer = { author: ASSISTANT_AUTHOR, text: 'The one in Figure 1.' };
  await answerNoteInFile(project, 'main.tex', first!.id, answer, (text, edit) =>
    review.follow('main.tex', text, edit),
  );
  await cards().getByText('The one in Figure 1.').waitFor();
  await cards().getByText(ASSISTANT_AUTHOR).waitFor();
  await driver.see('The assistant made 1 change');
  await picture('panel');

  // The check knows them too.
  await driver.compiled();
  await driver.click('Check document');
  await driver.see('There are 2 open notes');

  // The PDF with notes, which leaves the files and the normal PDF as they are.
  const before = driver.read('main.tex');
  const target = path.join(driver.folder, 'for reader.pdf');
  await driver.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath,
    })) as unknown as typeof dialog.showSaveDialog;
  }, target);
  await page.getByRole('button', { name: 'More for this PDF' }).click();
  await page.getByRole('button', { name: 'Save PDF with notes' }).click();
  await driver.see('Saved as for reader.pdf.');
  expect(fs.statSync(target).size).toBeGreaterThan(1000);
  expect(driver.read('main.tex')).toBe(before);
  const withNotes = await readPdf(target);
  expect(withNotes).toMatch(/Which one\?.*The one in Figure 1\./);
  expect(withNotes).toContain('make this shorter');
  expect(await readPdf(path.join(project, '.build', 'main.pdf'))).not.toContain('shorter');

  // Done in the list opens the file of the note, where Ctrl+Z brings it back.
  await panel().getByRole('listitem').filter({ hasText: 'shorter' }).getByText('Done').click();
  await waitForFile('part.tex', 'A part\r\nwith words.');
  await vi.waitFor(() => expect(driver.read('part.tex')).not.toContain('Note by'), 8000);
  await page.keyboard.press('Control+z');
  await cards().waitFor();
  await panel()
    .getByRole('button', { name: /Which one/ })
    .click();
  await page.locator('.v-note-words, .v-note-quote').first().waitFor();
  await driver.see('project / main.tex');
});
