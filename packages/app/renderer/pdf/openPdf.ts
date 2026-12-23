/**
 * Opens a PDF with pdf.js; for the preview and for images in the visual view.
 */

import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Reading PDFs is slow work, so pdf.js does it in a background worker.
GlobalWorkerOptions.workerSrc = workerUrl;

/** pdf.js's data files for special fonts and images; see electron.vite.config.ts. */
const DATA = new URL('pdfjs/', document.baseURI).href;

/**
 * Opens a PDF. Call `loadingTask.destroy()` on the result to free its memory.
 *
 * @param data Contents of the file. pdf.js takes it over, so pass a copy.
 */
export function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  return getDocument({
    data,
    cMapUrl: `${DATA}cmaps/`,
    iccUrl: `${DATA}iccs/`,
    standardFontDataUrl: `${DATA}standard_fonts/`,
    wasmUrl: `${DATA}wasm/`,
  }).promise;
}
