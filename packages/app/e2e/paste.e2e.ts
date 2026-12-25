/**
 * Tests pasting formatted text of other programs in the complete app.
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  GOOGLE_DOCS,
  LIBRE_OFFICE,
  readSample,
  VS_CODE,
  WEBSITE,
  WORD,
} from '../../core/latex/pastedSamples.ts';
import { DEFAULT_FONTS } from '../../core/latex/characters.ts';
import { pasteFormatted, readPasteSettings } from '../../core/latex/pasteFormatted.ts';
import { readPasted } from '../../core/latex/readPasted.ts';
import { scanLatex } from '../../core/latex/scanLatex.ts';
import { AppDriver } from './appDriver.ts';

const TEXT = '\\documentclass{article}\n\\begin{document}\nHello.\n\nBye.\n\\end{document}\n';

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const start = async (files: Record<string, string>, view: 'Visual' | 'Code' = 'Visual') => {
  driver = await AppDriver.start(files);
  if (view === 'Visual') await driver.view(view);
  return driver;
};
/** Clicks a line and goes to its end. */
const goTo = async (line: string) => {
  await driver.page.locator('.cm-line', { hasText: line }).first().click();
  await driver.page.keyboard.press('End');
};

/** What @reda/core makes of a sample after "Bye.", without the app and its browser. */
function expected(html: string, text = TEXT, after = 'Bye.'): string {
  const at = text.indexOf(after) + after.length;
  const { edit } = pasteFormatted(
    text,
    scanLatex(text),
    { from: at, to: at },
    readPasted(readSample(html)),
    { settings: readPasteSettings([text]), fonts: DEFAULT_FONTS, plain: '' },
  )!;
  let result = '';
  let from = 0;
  for (const change of edit.changes) {
    result += text.slice(from, change.from) + change.insert;
    from = change.to;
  }
  return result + text.slice(from);
}

describe('pasting formatted text in the visual view', () => {
  it('keeps the formatting of Word, says what is missing, and is one step for Ctrl+Z', async () => {
    const app = await start({ 'main.tex': TEXT });
    const { page } = app;
    const ink = await app.pdfInk();
    await goTo('Bye.');
    await page.keyboard.type('!');
    await app.pasteHtml(WORD, 'Load & strength\r\nThe steel beam\r\nBeam\tLoad\r\n');
    await page.locator('.v-heading', { hasText: 'Load & strength' }).waitFor();
    await app.see('1 comment and 1 picture were not pasted.');
    await page.locator('.v-table td', { hasText: 'A&B' }).waitFor();
    // Word's plain text has a tab, but the text is more than a table.
    expect(await app.saved()).toBe(expected(WORD, TEXT.replace('Bye.', 'Bye.!'), 'Bye.!'));
    await expect.poll(() => app.pdfInk(), { timeout: 10_000 }).toBeGreaterThan(2 * ink);
    // The message stays after the compile.
    await app.see('1 equation is missing. Its place is marked with TODO.');
    await app.see('No problems found.');

    await app.click('Check document');
    const panel = page.getByRole('region', { name: 'Check before handing in' });
    await panel.getByText('TODO is still in the text').waitFor();
    await panel.getByRole('button', { name: 'Close the check' }).click();

    await goTo('Hello.');
    await page.keyboard.press('Control+z');
    expect(await app.saved()).toBe(TEXT.replace('Bye.', 'Bye.!'));
    await page.keyboard.press('Control+z');
    expect(await app.saved()).toBe(TEXT);
  });

  it('reads Google Docs, LibreOffice and websites', async () => {
    const app = await start({ 'main.tex': TEXT });
    const { page } = app;
    for (const html of [GOOGLE_DOCS, LIBRE_OFFICE, WEBSITE]) {
      await goTo('Bye.');
      await app.pasteHtml(html, 'text');
      expect(await app.saved()).toBe(expected(html));
      await app.see('No problems found.');
      await page.keyboard.press('Control+z');
      expect(await app.saved()).toBe(TEXT);
    }
  });

  it('runs and loads nothing of the copied page', async () => {
    const app = await start({ 'main.tex': TEXT });
    const requests: string[] = [];
    app.page.on('request', (request) => requests.push(request.url()));
    await goTo('Bye.');
    await app.pasteHtml(
      '<b>Text</b><img src="https://example.org/a.png" onerror="window.trap = 1">' +
        '<img src="x" onerror="window.trap = 1"><script>window.trap = 2</script>' +
        '<iframe src="https://example.org/"></iframe><a href="javascript:window.trap = 3">c</a>',
      'text',
    );
    await app.see('2 pictures and 1 video were not pasted.');
    expect(await app.saved()).toBe(TEXT.replace('Bye.', 'Bye.\\textbf{Text}c'));
    expect(await app.page.evaluate(() => 'trap' in window)).toBe(false);
    expect(requests.filter((url) => url.includes('example.org'))).toEqual([]);
    // Chromium reports that it ignores the two "onerror", although they could not run anyway.
    const reports = app.pageErrors.splice(0);
    expect(reports.every((report) => report.includes('inline event handler'))).toBe(true);
  });

  it('pastes a listing, plain text and its own text as before', async () => {
    const app = await start({ 'main.tex': TEXT.replace('Hello.', '\\textbf{Hello} you.') });
    const { page } = app;
    await goTo('Bye.');
    await page.keyboard.type(' ');
    await app.pasteHtml(VS_CODE, '\\section{Title}\n50\\% of $x$');
    expect(await app.saved()).toContain('Bye. \\section{Title}\n50\\% of $x$\n');
    await page.keyboard.press('Control+z');

    // Copied like the browser does it, but without the clipboard of the user.
    await goTo('Hello');
    await page.keyboard.press('Shift+Home');
    const copied = await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      const event = new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true });
      document.querySelector('.cm-content')!.dispatchEvent(event);
      return [clipboardData.getData('text/html'), clipboardData.getData('text/plain')];
    });
    expect(copied).toEqual(['', '\\textbf{Hello} you.']);
    await goTo('Bye.');
    await app.pasteHtml(copied[0]!, copied[1]!);
    expect(await app.saved()).toContain('Bye. \\textbf{Hello} you.\n');
  });

  it('pastes only the text with Ctrl+Shift+V', async () => {
    const app = await start({ 'main.tex': TEXT });
    await goTo('Bye.');
    // The browser itself would paste the clipboard of the user after this key.
    await app.page.evaluate(() =>
      document
        .querySelector('.cm-content')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true }),
        ),
    );
    await app.pasteHtml('<h1>A & <b>b</b></h1>', ' A & b');
    expect(await app.saved()).toBe(TEXT.replace('Bye.', 'Bye. A \\& b'));
  });

  it('puts only words into a caption, and nothing but text into opened code', async () => {
    const figure =
      '\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics{a.png}\n  \\caption{Old}\n\\end{figure}';
    const text = TEXT.replace('Hello.', `${figure}\n\n\\unknown{code}`);
    const app = await start({ 'main.tex': text });
    const html = '<h2>New</h2><ul><li><b>one</b></li></ul>';
    await goTo('Old');
    await app.pasteHtml(html, 'New\none');
    await app.see('they do not fit here.');
    await app.page.locator('.v-block', { hasText: '\\unknown' }).click();
    await app.page.keyboard.press('Home');
    await app.pasteHtml(html, 'new');
    const now = await app.saved();
    expect(now).toContain('\\caption{OldNew \\textbf{one}}');
    expect(now).not.toContain('\\subsection');
  });
});

describe('pasting formatted text elsewhere', () => {
  it('adds no package in an included file, and still compiles', async () => {
    const files = {
      'main.tex': TEXT.replace('Hello.', '\\input{part}'),
      'part.tex': 'Bye.\r\n',
    };
    const app = await start(files);
    await app.open('part.tex');
    await goTo('Bye.');
    await app.pasteHtml(WORD, 'x');
    const part = await app.saved('part.tex');
    expect(part).toContain('a site (https://example.org/a\\_b?x=1\\&y=50\\%25)');
    expect(part).toContain('\\hline');
    expect(part.replaceAll('\r\n', '')).not.toContain('\n');
    await app.see('No problems found.');
    expect(app.read('main.tex')).toBe(files['main.tex']);
  });

  it('is only text in the code view, except for a table alone', async () => {
    const app = await start({ 'main.tex': TEXT }, 'Code');
    await goTo('Bye.');
    await app.pasteHtml(GOOGLE_DOCS, ' A & b');
    expect(await app.saved()).toBe(TEXT.replace('Bye.', 'Bye. A & b'));
    await app.page.keyboard.press('Control+z');
    await app.pasteHtml(
      '<p class=MsoNormal>A</p><table><tr><td>b</td><td>c</td></tr></table>',
      'A\nb\tc',
    );
    expect(await app.saved()).toBe(TEXT.replace('Bye.', 'Bye.A\nb\tc'));
    await app.page.keyboard.press('Control+z');
    const cell = (text: string) => `<td><p class=MsoNormal>${text}</p><p>more</p></td>`;
    await app.pasteHtml(`<table><tr>${cell('b')}${cell('c')}</tr></table>`, 'b\nmore\tc\nmore\n');
    expect(await app.saved()).toContain('    b more & c more \\\\\n');
  });
});
