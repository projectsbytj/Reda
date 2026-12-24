/**
 * Measures the images of a PDF: how many dots they have, and how large they are on paper.
 */

import { OPS } from 'pdfjs-dist';
import type { PrintedImage } from '@reda/core/browser';
import { openPdf } from './openPdf.ts';

/** Six numbers that move, turn and scale, as in PostScript. */
type Matrix = readonly [number, number, number, number, number, number];

const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.length === 6 && value.every((entry) => typeof entry === 'number');

/** Lists the images of all pages. */
export async function printedImages(data: Uint8Array): Promise<PrintedImage[]> {
  const pdf = await openPdf(data.slice());
  try {
    const images: PrintedImage[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { fnArray, argsArray } = await page.getOperatorList();
      let matrix: Matrix = [1, 0, 0, 1, 0, 0];
      const saved: Matrix[] = [];
      fnArray.forEach((operation, index) => {
        const args = argsArray[index] as unknown[] | null;
        if (operation === OPS.save) saved.push(matrix);
        else if (operation === OPS.restore) matrix = saved.pop() ?? matrix;
        else if (operation === OPS.transform && isMatrix(args)) matrix = multiply(matrix, args);
        else if (operation === OPS.paintFormXObjectBegin) {
          saved.push(matrix);
          if (isMatrix(args?.[0])) matrix = multiply(matrix, args[0]);
        } else if (operation === OPS.paintFormXObjectEnd) matrix = saved.pop() ?? matrix;
        else if (operation === OPS.paintImageXObject && args) {
          const [, width, height] = args as [unknown, number, number];
          // An image fills a square of one unit, which the matrix makes larger; in points.
          const across = width / (Math.hypot(matrix[0], matrix[1]) / 72);
          const down = height / (Math.hypot(matrix[2], matrix[3]) / 72);
          images.push({ width, height, resolution: Math.min(across, down) });
        }
      });
      page.cleanup();
    }
    return images;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
