/**
 * Tests figures in the visual view of the complete app: the picture, its caption and its
 * controls, and that LaTeX can compile what they write.
 */

import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

/** Creates a PNG image in one shade of grey, from 0 for black to 255 for white. */
function png(width: number, height: number, shade: number): Buffer {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per dot; the other settings are 0
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, shade)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', header),
    part('IDAT', deflateSync(Buffer.concat(Array<Buffer>(height).fill(row)))),
    part('IEND', Buffer.alloc(0)),
  ]);
}

/** A PDF page of 200 by 100 points that is completely black. */
const PDF = (() => {
  const paint = '0 0 200 100 re f';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<<>>>>',
    `<</Length ${paint.length}>>stream\n${paint}\nendstream`,
  ];
  let text = '%PDF-1.4\n';
  // LaTeX needs the table that says where every object starts.
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, index) => {
    table += `${String(text.length).padStart(10, '0')} 00000 n \n`;
    text += `${index + 1} 0 obj${object}\nendobj\n`;
  });
  const start = text.length;
  text += `${table}trailer<</Root 1 0 R/Size ${objects.length + 1}>>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(text);
})();

const doc = (body: string, settings = '\\usepackage{graphicx}\n') =>
  `\\documentclass{article}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;

const figure = (
  caption: string,
  { image = 'figures/beam.png', width = '0.8', place = 'htbp' } = {},
) =>
  [
    `\\begin{figure}[${place}]`,
    '  \\centering',
    `  \\includegraphics[width=${width}\\linewidth]{${image}}`,
    `  \\caption{${caption}}`,
    '  \\label{fig:beam}',
    '\\end{figure}',
  ].join('\n');

let driver: AppDriver;

async function start(files: Record<string, string | Uint8Array>): Promise<AppDriver> {
  driver = await AppDriver.start(files);
  await driver.view('Visual');
  return driver;
}

/** The shade in the middle of the picture on screen, or null while there is none. */
const shade = () =>
  driver.page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.v-picture canvas');
    if (!canvas) return null;
    const { width, height } = canvas;
    return canvas.getContext('2d')!.getImageData(width >> 1, height >> 1, 1, 1).data[0]!;
  });
const seesShade = (expected: number | null) =>
  expect.poll(shade, { timeout: 10_000 }).toBe(expected);

/** The width of the picture as a part of the text width, in percent. */
const pictureWidth = () =>
  driver.page.evaluate(() => {
    const width = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect().width;
    return Math.round((width('.v-picture') / width('.v-figure')) * 100);
  });

const controls = () => driver.page.getByRole('toolbar', { name: 'Figure' });
const caption = () => driver.page.locator('.v-figure-caption');

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('a figure', () => {
  it('is pasted, described, changed and compiled without seeing code', async () => {
    const app = await start({ 'main.tex': doc('Hello.\n\nBye.', '') });
    const { page } = app;
    await page.locator('.cm-line', { hasText: 'Hello.' }).click();
    await app.pasteImage('beam.png', png(60, 30, 0).toString('base64'));
    await app.see('Write a caption');
    await page.keyboard.type('A beam of 5 % steel');
    await page.getByText('Write a caption').waitFor({ state: 'detached' });
    await seesShade(0);
    expect(await pictureWidth()).toBe(80);
    expect(await app.editorText()).not.toContain('\\');

    const text = (options: Parameters<typeof figure>[1], settings = '') =>
      doc(
        `Hello.\n\n${figure('A beam of 5 \\% steel', options)}\n\nBye.`,
        `${settings}\\usepackage{graphicx}\n`,
      );
    expect(await app.saved()).toBe(text({}));

    await page.locator('.v-picture').click();
    await controls().getByRole('button', { name: 'Medium' }).click();
    expect(await pictureWidth()).toBe(60);
    await controls().getByLabel('Width').fill('35');
    await page.keyboard.press('Enter');
    expect(await pictureWidth()).toBe(35);
    await controls().getByLabel('Placement').selectOption('Exactly here');
    const small = text({ width: '0.35', place: 'H' }, '\\usepackage{float}\n');
    expect(await app.saved()).toBe(small);
    await app.see('No problems found.');

    const choosing = page.waitForEvent('filechooser');
    await controls().getByRole('button', { name: 'Replace image' }).click();
    await (
      await choosing
    ).setFiles({
      name: 'beam.png',
      mimeType: 'image/png',
      buffer: png(30, 30, 90),
    });
    await seesShade(90);
    expect(await app.saved()).toBe(small.replace('beam.png', 'beam-2.png'));
    await app.see('No problems found.');

    // Every choice is one step, and the controls stay open.
    await page.locator('.v-picture').click();
    for (const [width, shown] of [
      [35, 0],
      [35, 0],
      [60, 0],
      [80, 0],
    ] as const) {
      await page.keyboard.press('Control+z');
      await seesShade(shown);
      expect(await pictureWidth()).toBe(width);
    }
    await controls().waitFor();
    expect(await app.saved()).toBe(text({}));
  });

  it('has a caption that is edited like other text', async () => {
    const app = await start({
      'main.tex': doc(`One.\n\n${figure('A \\textbf{long} beam')}\n\nTwo.`),
      'figures/beam.png': png(60, 30, 0),
    });
    const { page } = app;
    await caption().getByText('beam').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' with ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('F_1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Then ');
    const typed = figure('A \\textbf{long} beam with \\textbf{F\\_1}');
    expect(await app.saved()).toBe(doc(`One.\n\n${typed}\n\nThen Two.`));

    // Selecting the whole line and typing keeps the picture.
    await caption().click({ clickCount: 3 });
    await page.keyboard.type('New');
    expect(await app.saved()).toBe(doc(`One.\n\n${figure('New')}\n\nThen Two.`));
  });

  it('needs two keys to be deleted, and undo brings it back', async () => {
    const text = doc(`One.\n\n${figure('Beam')}\n\nTwo.`);
    const app = await start({ 'main.tex': text, 'figures/beam.png': png(60, 30, 0) });
    const { page } = app;
    await caption().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await controls().waitFor();
    // The keys belong to the picture now, so no text cursor is shown.
    await page.locator('.cm-cursor-primary').waitFor({ state: 'hidden' });
    // Moving away and back closes the controls, and nothing has changed.
    await page.keyboard.press('ArrowDown');
    await controls().waitFor({ state: 'detached' });
    await page.locator('.v-picture').click();
    await page.keyboard.press('Escape');
    await controls().waitFor({ state: 'detached' });
    await page.locator('.cm-cursor-primary').waitFor({ state: 'attached' });
    expect(await app.editorText()).toContain('Beam');

    await page.locator('.v-picture').click();
    await page.keyboard.press('Delete');
    await page.locator('.v-picture').waitFor({ state: 'detached' });
    expect(await app.saved()).toBe(doc('One.\n\nTwo.'));
    await page.keyboard.press('Control+z');
    await page.locator('.v-picture').waitFor();
    expect(await app.saved()).toBe(text);
  });

  it('can be used with the keyboard', async () => {
    const app = await start({
      'main.tex': doc(`One.\n\n${figure('Beam')}\n\nTwo.`),
      'figures/beam.png': png(60, 30, 0),
    });
    const { page } = app;
    await page.locator('.v-picture').click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    expect(await pictureWidth()).toBe(40);
    await page.keyboard.press('Control+z');
    expect(await pictureWidth()).toBe(80);
    await page.keyboard.press('Escape');
    await controls().waitFor({ state: 'detached' });
    await page.keyboard.type('Steel ');
    await page.locator('.v-picture').click();
    await page.keyboard.press('Enter');
    await page.keyboard.type('!');
    await page.locator('.v-picture').click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('Now ');
    expect(await app.saved()).toBe(doc(`One.\n\n${figure('Steel Beam!')}\n\nNow Two.`));
  });

  it('shows its code, and a box when the picture would differ from the PDF', async () => {
    const cropped = '\\begin{figure}\\includegraphics[angle=90]{figures/beam.png}\\end{figure}';
    const app = await start({
      'main.tex': doc(`${figure('Beam')}\n\n${cropped}`),
      'figures/beam.png': png(60, 30, 0),
    });
    await app.page.locator('.v-chip', { hasText: 'Figure' }).waitFor();
    expect(await app.page.locator('.v-picture').count()).toBe(1);
    await app.page.locator('.v-picture').click();
    await controls().getByRole('button', { name: 'Edit code' }).click();
    await app.page.locator('.cm-line', { hasText: '\\includegraphics[width' }).waitFor();
    await app.page.keyboard.press('Escape');
    await app.page.locator('.v-picture').waitFor();
  });
});

describe('the picture', () => {
  it('follows the file: missing, added, changed and deleted', async () => {
    const app = await start({ 'main.tex': doc(figure('Beam')), 'figures/other.png': png(9, 9, 5) });
    await app.see('figures/beam.png was not found.');
    app.write('figures/beam.png', png(60, 30, 10));
    await seesShade(10);
    app.write('figures/beam.png', png(30, 60, 200));
    await seesShade(200);
    app.delete('figures/beam.png');
    await app.see('figures/beam.png was not found.');

    const choosing = app.page.waitForEvent('filechooser');
    await app.click('Find image');
    await (await choosing).setFiles(path.join(app.folder, 'project', 'figures', 'other.png'));
    await seesShade(5);
    expect(await app.saved()).toContain('{figures/other-2.png}');
  });

  it('shows the first page of a PDF, also through \\graphicspath and without an ending', async () => {
    const app = await start({
      'main.tex': doc(
        figure('Beam', { image: 'plot' }),
        '\\usepackage{graphicx}\n\\graphicspath{{figures/}}\n',
      ),
      'figures/plot.pdf': PDF,
    });
    await seesShade(0);
    await app.see('No problems found.');
  });

  it('stays within the page when it is tall', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    const { page } = app;
    await page.locator('.cm-line', { hasText: 'Hello.' }).click();
    // At 80 % of the text width, this image would be taller than the page with its caption.
    await app.pasteImage('tall.png', png(100, 200, 0).toString('base64'));
    await app.see('Write a caption');
    await page.keyboard.type('Tall');
    await seesShade(0);
    const code = (width: string) =>
      `[width=${width}\\linewidth, height=0.8\\textheight, keepaspectratio]{figures/tall.png}`;
    expect(await app.saved()).toContain(code('0.8'));
    await app.see('No problems found.');

    // The controls say why a larger width changes nothing.
    await page.locator('.v-picture').click();
    await app.see('As large as the page allows');
    await controls().getByRole('button', { name: 'Full' }).click();
    expect(await app.saved()).toContain(code(''));
    await app.see('No problems found.');
    await controls().getByRole('button', { name: 'Small' }).click();
    await controls().getByText('As large as the page allows').waitFor({ state: 'hidden' });
  });

  it('stays in place when it is clicked while the text still scrolls', async () => {
    const app = await start({
      'main.tex': doc(`Hello.\n${figure('Tall')}`),
      'figures/beam.png': png(100, 200, 0),
    });
    const { page } = app;
    await app.resize(1024, 640);
    await seesShade(0);
    // The end of the document, so that the top of the picture is out of view.
    await page.locator('.cm-content').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+End');
    const picture = page.locator('.v-picture');
    const top = async () => (await picture.boundingBox())!.y;
    const area = (await page.locator('.cm-scroller').boundingBox())!;
    await expect.poll(top).toBeLessThan(area.y - 50);
    // Both in the same moment, as with a touchpad, before the editor has seen the scrolling.
    const before = await page.evaluate(() => {
      document.querySelector('.cm-scroller')!.scrollTop -= 30;
      const element = document.querySelector('.v-picture')!;
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return element.getBoundingClientRect().top;
    });
    await controls().waitFor();
    // The editor measures again a moment later, and must not scroll then.
    await page.waitForTimeout(300);
    expect(Math.abs((await top()) - before)).toBeLessThan(2);
    await controls().getByRole('button', { name: 'Small' }).click();
  });

  it('is brought back into the page by choosing a width', async () => {
    const app = await start({
      'main.tex': doc(figure('Tall')),
      'figures/beam.png': png(100, 200, 0),
    });
    await app.see(/This figure or table is .* too tall for the page/);
    await seesShade(0);
    await app.page.locator('.v-picture').click();
    await controls().getByRole('button', { name: 'Large' }).click();
    await app.see('No problems found.');
  });

  it('never shows files outside the project', async () => {
    const app = await start({ 'main.tex': doc(figure('Beam', { image: '../secret.png' })) });
    await app.see('is outside the project folder');
  });

  it('can get a caption, and takes a dropped image', async () => {
    const app = await start({
      'main.tex': doc('\\begin{figure}\n  \\includegraphics{a.png}\n\\end{figure}'),
      'a.png': png(60, 30, 0),
    });
    await seesShade(0);
    await app.click('Add caption');
    await app.page.keyboard.type('Beam');
    await app.dropImageOnPicture('b.png', png(60, 30, 77).toString('base64'));
    await seesShade(77);
    expect(await app.saved()).toBe(
      doc('\\begin{figure}\n  \\includegraphics{figures/b.png}\n  \\caption{Beam}\n\\end{figure}'),
    );
  });
});
