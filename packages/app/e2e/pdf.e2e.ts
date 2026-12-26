/**
 * Tests the PDF preview: searching, selecting and copying text, and following links.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

const doc = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** Starts the app and waits until the text of the first page can be selected. */
async function start(text: string): Promise<AppDriver> {
  driver = await AppDriver.start({ 'main.tex': text });
  await driver.page.locator('.pdf-text > span').first().waitFor();
  return driver;
}

/** The pages, which take the keyboard focus. */
const pages = () => driver.page.getByRole('group', { name: 'Pages of the PDF' });

const field = () => driver.page.getByRole('textbox', { name: 'Find in the PDF' });

/** Waits until the search field says this. */
const results = (text: string) =>
  driver.page.getByRole('search').getByText(text, { exact: true }).waitFor({ timeout: 15_000 });

/** The texts that are marked as results, or as the current one. */
const marked = (name = 'pdf-match-current') =>
  driver.page.evaluate(
    (key) =>
      Array.from(CSS.highlights.get(key) ?? [], (range) =>
        range.startContainer.textContent!.slice(range.startOffset, range.endOffset),
      ),
    name,
  );

const scrollTop = () => pages().evaluate((element) => element.scrollTop);

/** Presses the mouse at one place, in points of the first page, and releases it at another. */
async function drag(from: [number, number], to: [number, number]): Promise<void> {
  const { mouse } = driver.page;
  const box = (await driver.page.locator('.pdf-page').first().boundingBox())!;
  const at = ([x, y]: [number, number]) =>
    [box.x + (x / 612) * box.width, box.y + (y / 792) * box.height] as const;
  await mouse.move(...at(from));
  await mouse.down();
  await mouse.move(...at(to), { steps: 8 });
  await mouse.up();
}

/** Copies with the keyboard and returns what is on the clipboard. */
async function copied(): Promise<string> {
  await driver.app.evaluate(({ clipboard }) => clipboard.writeText('nothing'));
  await driver.page.keyboard.press('Control+c');
  await expect
    .poll(() => driver.app.evaluate(({ clipboard }) => clipboard.readText()))
    .not.toBe('nothing');
  return driver.app.evaluate(({ clipboard }) => clipboard.readText());
}

describe('searching in the PDF', () => {
  it('marks all results, goes through them and gives the focus back', async () => {
    const narrow = '\\parbox{2.2cm}{\\hspace{0pt}characterization}';
    await start(doc(`An efficient office. Café.\\newpage ${narrow}\n\nOffice OFFICE cafe.`));
    const { page } = driver;
    await pages().click();
    await page.keyboard.press('Control+f');
    await page.keyboard.type('office');
    await results('1 of 3');
    expect(await marked()).toEqual(['office']);
    await page.keyboard.press('Enter');
    await results('2 of 3');
    await driver.see('Page 2 of 2');
    await page.keyboard.press('ArrowDown');
    await results('3 of 3');
    expect(await marked()).toEqual(['OFFICE']);
    await page.keyboard.press('Enter');
    await results('1 of 3');
    await page.keyboard.press('Shift+Enter');
    await results('3 of 3');

    // A word that LaTeX has split at the end of a line.
    await field().fill('characterization');
    await results('1 of 1');
    expect((await marked()).join('').replace('-', '')).toBe('characterization');
    expect((await marked()).length).toBeGreaterThan(1);
    await field().fill('cafe');
    // From the last result on, not from the start of the document.
    await results('2 of 2');
    await field().fill('zebra');
    await results('Not found');
    expect(await marked('pdf-match')).toEqual([]);

    await page.keyboard.press('Escape');
    await field().waitFor({ state: 'detached' });
    expect(await pages().evaluate((element) => element === document.activeElement)).toBe(true);
    // In the text, the same keys search the text.
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+f');
    await page.locator('.cm-search').waitFor();
    expect(await field().count()).toBe(0);
  });

  it('continues in the new PDF after a compile, without scrolling', async () => {
    const lines = Array.from({ length: 150 }, (_, i) => `Line ${i} has a beam.`).join('\n\n');
    await start(doc(`Start.\n\n${lines}`));
    await driver.page.getByTitle('Find in the PDF (Ctrl+F)').click();
    await field().fill('BEAM');
    await results('1 of 150');
    for (let i = 0; i < 5; i++) await field().press('ArrowUp');
    await results('146 of 150');
    const place = await scrollTop();
    expect(place).toBeGreaterThan(500);
    await driver.typeAfter('Start.', ' Another beam.');
    await driver.page.keyboard.press('Control+s');
    await results('147 of 151');
    expect(await scrollTop()).toBe(place);
    expect(await marked()).toEqual(['beam']);
  });

  it('searches a long document and keeps only the pages near the view', async () => {
    const body = Array.from({ length: 150 }, (_, i) => `Page number ${i}.`).join('\\newpage ');
    await start(doc(`${body} The needle.`));
    await pages().press('Control+f');
    await driver.page.keyboard.type('needle');
    await results('1 of 1');
    await driver.see('Page 150 of 150');
    await vi.waitFor(async () => {
      expect(await driver.page.locator('.pdf-text').count()).toBeLessThan(15);
      expect(await driver.page.locator('.pdf-page canvas').count()).toBeLessThan(15);
    });
  });
});

describe('selecting text in the PDF', () => {
  it('copies lines, also over two pages', async () => {
    await start(doc('First efficient line.\n\nSecond line.\\newpage Third line.\n\nLast one.'));
    await drag([146, 131], [500, 143]);
    expect(await copied()).toBe('First efficient line.\nSecond line.');

    const { page } = driver;
    for (let i = 0; i < 4; i++) await page.getByTitle('Smaller').click();
    // Every click draws new pages, so this waits until they stay where they are.
    const layout = () =>
      page
        .locator('.pdf-page')
        .evaluateAll((found) =>
          found
            .map((element) => element.getBoundingClientRect())
            .map(({ y, height }) => [y, height]),
        );
    let places: number[][] = [];
    await vi.waitFor(
      async () => {
        const before = places;
        places = await layout();
        expect(places).toEqual(before);
        expect(places).toHaveLength(2);
        expect(await page.locator('.pdf-text').count()).toBe(2);
      },
      { timeout: 10_000, interval: 300 },
    );
    // Where the second page starts, in the points of the first one.
    const [[firstY, height], [nextY]] = places as [[number, number], [number, number]];
    const second = ((nextY - firstY) / height) * 792;
    await drag([146, 143], [500, second + 131]);
    // The number at the bottom of the page is between the two.
    expect(await copied()).toBe('Second line.\n1\nThird line.');
  });

  it('keeps the text exactly on the picture in every size', async () => {
    await start(doc('\\noindent Alignment matters.\\hfill End'));
    const { page } = driver;
    const place = () =>
      page.evaluate(() => {
        const box = document.querySelector('.pdf-page')!.getBoundingClientRect();
        const spans = [...document.querySelectorAll('.pdf-text > span')];
        const of = (text: string) =>
          spans.find((span) => span.textContent === text)!.getBoundingClientRect();
        const first = of('Alignment matters.');
        return [first.left, first.right, of('End').right].map(
          (x) => ((x - box.left) / box.width) * 612,
        );
      });
    const check = async () => {
      const [left, right, end] = await place();
      expect(left).toBeCloseTo(133.77, 0);
      expect(right).toBeGreaterThan(205);
      expect(right).toBeLessThan(230);
      expect(end).toBeCloseTo(477.5, 0);
    };
    await check();
    for (const title of ['Larger', 'Larger', 'Fit width']) {
      const before = await page.locator('.pdf-page').first().elementHandle();
      await page.getByTitle(title).click();
      await page.waitForFunction((old) => !old?.isConnected, before);
      await check();
    }
    // A screen with more dots for each pixel.
    await driver.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(1.5),
    );
    await page.waitForFunction(() => window.devicePixelRatio === 1.5);
    await vi.waitFor(check, 5000);
  });

  it('works on a page in landscape', async () => {
    const body = '\\begin{landscape}\\noindent One wide line.\n\nTwo wide lines.\\end{landscape}';
    await start(doc(body, '\\usepackage{pdflscape}\n'));
    const { page } = driver;
    const box = (await page.locator('.pdf-page').first().boundingBox())!;
    expect(box.width).toBeGreaterThan(box.height);
    const line = async (text: string) =>
      (await page.locator('.pdf-text > span', { hasText: text }).boundingBox())!;
    const [first, second] = [await line('One wide'), await line('Two wide')];
    expect(first.width).toBeGreaterThan(first.height);
    expect(second.y).toBeGreaterThan(first.y);
    await page.mouse.move(first.x - 5, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(second.x + second.width + 40, second.y + second.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await copied()).toBe('One wide line.\nTwo wide lines.');
  });

  it('selects the page with Ctrl+A, and a longer part with Shift and a click', async () => {
    await start(doc('Some words here.\\newpage More words.\\newpage Last words.'));
    const { page } = driver;
    await pages().press('Control+a');
    expect(await copied()).toBe('Some words here.\n1');
    // Most of the pages in between were never drawn.
    await page.locator('.pdf-text > span', { hasText: 'Some' }).click({ position: { x: 1, y: 3 } });
    await pages().evaluate((element) => element.scrollTo(0, element.scrollHeight));
    const last = page.locator('.pdf-text > span', { hasText: 'Last words.' });
    const box = (await last.boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.click(box.x + box.width + 5, box.y + 3);
    await page.keyboard.up('Shift');
    expect(await copied()).toBe('Some words here.\n1\nMore words.\n2\nLast words.');
  });

  it('goes to the source with a double-click and selects nothing', async () => {
    await start(doc('One two three.'));
    const span = driver.page.locator('.pdf-text > span', { hasText: 'One two three' });
    await span.dblclick();
    await driver.page.locator('.cm-content:focus').waitFor();
    await driver.page.keyboard.type('X');
    expect(await driver.editorText()).toContain('One Xtwo three.');
    expect(await driver.page.evaluate(() => getSelection()!.isCollapsed)).toBe(true);
  });
});

describe('links in the PDF', () => {
  const linked = (options: string) =>
    doc(
      [
        '\\tableofcontents\\section{Start}See section~\\ref{end}.\\footnote{The note.}',
        '\\newpage Nothing here.\\newpage\\section{End}\\label{end}Done.\\newpage Last.',
      ].join('\n'),
      `\\usepackage{hyperref}\\hypersetup{${options}}\n`,
    );

  // The two ways in which hyperref writes where a link goes.
  it.each(['pdfview=XYZ', 'pdfview=FitH'])('goes there and back with %s', async (options) => {
    await start(linked(options));
    const { page } = driver;
    // Tectonic needs a second run for the contents, which happens in the same compile.
    const links = page.locator('.pdf-page').first().locator('.pdf-links button');
    await expect.poll(() => links.count()).toBe(4);
    const back = page.getByRole('button', { name: 'Back' });
    expect(await back.count()).toBe(0);

    await links.nth(1).click(); // "2 End" in the contents
    await driver.see('Page 3 of 4');
    const heading = page.locator('.pdf-text > span', { hasText: 'End' }).last();
    const top = (await heading.boundingBox())!.y - (await pages().boundingBox())!.y;
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(100);
    await back.click();
    await driver.see('Page 1 of 4');
    expect(await scrollTop()).toBe(0);
    await back.waitFor({ state: 'detached' });

    await links.nth(2).click(); // the reference
    await driver.see('Page 3 of 4');
    await page.keyboard.press('Alt+ArrowLeft');
    await driver.see('Page 1 of 4');

    // The footnote is in view already, so it only gets a mark.
    await links.nth(3).click();
    await page.locator('.pdf-page').first().locator('.pdf-highlight').waitFor();
    expect(await scrollTop()).toBe(0);
    expect(await back.count()).toBe(0);
  });

  it('asks before it opens a web address, and never opens anything else', async () => {
    const body = [
      '\\href{https://example.com/a_b?x=1&y=2}{Other text}',
      '\\href{mailto:me@example.com}{Mail}',
      '\\href{file:///etc/passwd}{File} \\href{run:calc.exe}{Program}',
      '\\href{javascript:alert(1)}{Script} \\href{ftp://example.com}{Server}',
    ].join('\n\n');
    await start(doc(body, '\\usepackage{hyperref}\n'));
    const { app, page } = driver;
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { opened });
      shell.openExternal = async (address) => void opened.push(address);
    });
    const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
    const links = page.locator('.pdf-links button');
    await expect.poll(() => links.count()).toBe(2);

    await links.first().click();
    await page.getByRole('dialog').getByText('https://example.com/a_b?x=1&y=2').waitFor();
    await driver.click('Cancel');
    expect(await opened()).toEqual([]);
    await links.first().click();
    await driver.click(/^Open$/);
    await expect.poll(opened).toEqual(['https://example.com/a_b?x=1&y=2']);
    await links.last().click();
    await driver.see('mailto:me@example.com');
    await page.keyboard.press('Escape');

    // The main process checks again, also if the page itself were taken over.
    const answer = await page.evaluate(() =>
      (window as unknown as { reda: { openWebLink(address: string): Promise<void> } }).reda
        .openWebLink('file:///etc/passwd')
        .then(String, String),
    );
    expect(answer).toContain('Reda only opens web and mail addresses.');
    expect((await opened()).length).toBe(1);
  });
});
