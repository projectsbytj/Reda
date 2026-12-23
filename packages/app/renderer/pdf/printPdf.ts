/**
 * Prints a PDF.
 *
 * Every page is drawn as a sharp picture on a page of its own, which only the printer sees
 * (see .print-pages in styles.css). Then the system's own print window opens.
 */

import { openPdf } from './openPdf.ts';

/** Dots per inch: what printers use for text. */
const RESOLUTION = 300;
/** Limits the memory for very large pages, such as posters. */
const MAX_SIDE = 6000;

/** Prints all pages. The promise ends when the print window is closed. */
export async function printPdf(data: Uint8Array): Promise<void> {
  const pdf = await openPdf(data.slice());
  const container = document.createElement('div');
  container.className = 'print-pages';
  const style = document.createElement('style');
  const addresses: string[] = [];
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      if (number === 1) {
        style.textContent = `@page { size: ${width}pt ${height}pt; margin: 0; }`;
      }
      const scale = Math.min(RESOLUTION / 72, MAX_SIDE / Math.max(width, height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      // A compressed picture, because the canvases of a long document would fill the memory.
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      canvas.width = 0;
      page.cleanup();
      if (!blob) throw new Error('A page could not be prepared for printing.');
      const image = document.createElement('img');
      image.src = URL.createObjectURL(blob);
      addresses.push(image.src);
      image.style.width = `${width}pt`;
      image.style.height = `${height}pt`;
      container.append(image);
      await image.decode();
    }
    document.head.append(style);
    document.body.append(container);
    // The page stands still until the print window is closed.
    window.print();
  } finally {
    container.remove();
    style.remove();
    for (const address of addresses) URL.revokeObjectURL(address);
    void pdf.loadingTask.destroy();
  }
}
