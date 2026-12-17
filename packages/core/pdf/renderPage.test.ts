/**
 * Tests the page images with a small PDF written by hand.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { countPages, renderPage } from './renderPage.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-pdf-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Writes a PDF with one page that is filled with red. */
function redPage(width: number, height: number): string {
  const drawing = `1 0 0 rg 0 0 ${width} ${height} re f`;
  const file = path.join(folder, `${width}.pdf`);
  fs.writeFileSync(
    file,
    `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Contents 4 0 R>> endobj
4 0 obj <</Length ${drawing.length}>> stream
${drawing}
endstream endobj
trailer <</Root 1 0 R>>
`,
  );
  return file;
}

/** Reads the size and the first dot from a PNG written by renderPage. */
function inspect(png: Buffer) {
  const start = png.indexOf('IDAT');
  const data = png.subarray(start + 4, start + 4 + png.readUInt32BE(start - 4));
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    firstDot: [...zlib.inflateSync(data).subarray(1, 5)],
  };
}

describe('renderPage', () => {
  it('draws a page in the right size and colours', async () => {
    const { png, pages } = await renderPage(redPage(200, 100), 1);
    expect(pages).toBe(1);
    expect(inspect(png!)).toEqual({ width: 300, height: 150, firstDot: [255, 0, 0, 255] });
  });

  it('limits the size of a poster', async () => {
    const { png } = await renderPage(redPage(4000, 2000), 1);
    expect(inspect(png!)).toMatchObject({ width: 1568, height: 784 });
  });

  it('says when there is no such page', async () => {
    const file = redPage(200, 100);
    expect(await renderPage(file, 2)).toEqual({ png: null, pages: 1 });
    expect(await countPages(file)).toBe(1);
  });
});
