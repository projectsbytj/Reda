/**
 * Turns a PDF page into a PNG image, so an AI assistant can look at the result.
 *
 * It uses PDFium, the PDF engine of Chrome, as WebAssembly: the same file runs on every
 * system. The engine is about 7 MB, so this file is not part of index.ts; only programs
 * that import "@reda/core/pdf" contain it.
 */

import fs from 'node:fs/promises';
import zlib from 'node:zlib';
import { PDFiumLibrary, type PDFiumDocument } from '@hyzyla/pdfium/inline';

/** 1.5 times the PDF's own size (108 dots per inch) keeps small text readable. */
const SCALE = 1.5;
/** AI models shrink larger images anyway, and a poster would otherwise become huge. */
const MAX_SIDE = 1568;

let library: Promise<PDFiumLibrary> | undefined;

/** Opens a PDF, uses it, and always frees its memory. */
async function withPdf<T>(file: string, use: (pdf: PDFiumDocument) => Promise<T> | T): Promise<T> {
  library ??= PDFiumLibrary.init({ disableBase64Warning: true });
  const pdf = await (await library).loadDocument(await fs.readFile(file));
  try {
    return await use(pdf);
  } finally {
    pdf.destroy();
  }
}

/** Counts the pages of a PDF. */
export async function countPages(file: string): Promise<number> {
  return withPdf(file, (pdf) => pdf.getPageCount());
}

/**
 * Draws one page.
 *
 * @param pageNumber Counted from 1.
 * @returns The image, or null if the PDF has no such page, and the number of pages.
 */
export async function renderPage(
  file: string,
  pageNumber: number,
): Promise<{ png: Buffer | null; pages: number }> {
  return withPdf(file, async (pdf) => {
    const pages = pdf.getPageCount();
    if (pageNumber < 1 || pageNumber > pages) return { png: null, pages };
    const page = pdf.getPage(pageNumber - 1);
    const { originalWidth, originalHeight } = page.getOriginalSize();
    const image = await page.render({
      scale: Math.min(SCALE, MAX_SIDE / Math.max(originalWidth, originalHeight)),
      render: 'bitmap',
    });
    return { png: encodePng(image.data, image.width, image.height), pages };
  });
}

/** Writes an RGBA picture in the PNG format, which needs only Node's own compression. */
function encodePng(pixels: Uint8Array, width: number, height: number): Buffer {
  const rowLength = width * 4;
  // PNG stores one extra byte before each row: the filter, where 0 means none.
  const rows = Buffer.alloc((rowLength + 1) * height);
  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * rowLength, (y + 1) * rowLength), y * (rowLength + 1) + 1);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per colour
  header[9] = 6; // red, green, blue and transparency

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), // marks a file as PNG
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** One part of a PNG file: its length, its name, the data and a checksum. */
function pngChunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, checksum]);
}
