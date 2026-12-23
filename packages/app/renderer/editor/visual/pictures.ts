/**
 * The images of the open document, ready to draw.
 *
 * Images are only read when a figure comes into view. They are kept as small copies, and
 * only the ones used last, so a document with many large photos does not fill the memory.
 * The size of every image is kept, so that the text does not jump when it is drawn again.
 */

import { AnnotationMode } from 'pdfjs-dist';
import { isTallImage, type ImageResult } from '@reda/core/browser';
import { openPdf } from '../../pdf/openPdf.ts';

/** The largest copy, in dots. Enough for the full text width on a sharp screen. */
const MAX_WIDTH = 1400;
const MAX_HEIGHT = 2000;
/** How many images that are not on screen stay in memory. */
const MAX_UNUSED = 10;

/** What is known about an image. */
export interface Picture {
  /** Loading also stands for an image that was seen before and is read again. */
  status: 'loading' | 'ready' | Exclude<ImageResult['status'], 'found'>;
  /** The copy to draw; only when it is ready. */
  image: HTMLCanvasElement | null;
  /** Size in points of 1/72 inch; null until the image was read once. */
  size: { width: number; height: number } | null;
}

interface Entry {
  picture: Picture;
  /** The file that was found, relative to the project folder. */
  file: string | null;
  listeners: Set<() => void>;
  /** Counts the requests, so that a slow old one cannot replace a newer one. */
  latest: number;
}

export class PictureStore {
  readonly #read: (path: string) => Promise<ImageResult>;
  /** By the path in the document. The one used last is at the end. */
  readonly #entries = new Map<string, Entry>();

  /** @param read Reads an image by its path in the open document. */
  constructor(read: (path: string) => Promise<ImageResult>) {
    this.#read = read;
  }

  /** Returns what is known about an image now. */
  get(path: string): Picture {
    return this.#entry(path).picture;
  }

  /**
   * Reads an image if necessary, and calls the listener for every news about it.
   *
   * @returns A function that stops listening.
   */
  watch(path: string, listener: () => void): () => void {
    const entry = this.#entry(path);
    this.#entries.delete(path);
    this.#entries.set(path, entry);
    entry.listeners.add(listener);
    if (entry.latest === 0) void this.#load(path, entry);
    return () => {
      entry.listeners.delete(listener);
      this.#forgetUnused();
    };
  }

  /**
   * Reads images again after files in the project changed.
   *
   * @param changed Paths relative to the project folder.
   */
  refresh(changed: readonly string[]): void {
    for (const [path, entry] of this.#entries) {
      // Any new file can be the one that was missing.
      const isAffected = entry.file === null || changed.includes(entry.file);
      if (!isAffected || entry.latest === 0) continue;
      if (entry.listeners.size > 0) void this.#load(path, entry);
      else entry.latest = 0; // the next figure that shows it reads it again
    }
  }

  /** Forgets everything, because another document was opened. */
  clear(): void {
    this.#entries.clear();
  }

  #entry(path: string): Entry {
    let entry = this.#entries.get(path);
    if (!entry) {
      const picture: Picture = { status: 'loading', image: null, size: null };
      entry = { picture, file: null, listeners: new Set(), latest: 0 };
      this.#entries.set(path, entry);
    }
    return entry;
  }

  async #load(path: string, entry: Entry): Promise<void> {
    const request = ++entry.latest;
    let file: string | null = null;
    let picture: Picture;
    try {
      const result = await this.#read(path);
      if (result.status === 'found') {
        file = result.file;
        picture = await (result.type === 'pdf' ? drawPdf(result.bytes) : drawImage(result.bytes));
      } else picture = { status: result.status, image: null, size: null };
    } catch (error) {
      // For example a damaged file. LaTeX explains that in the error panel.
      console.warn('An image could not be shown', error);
      picture = { status: 'unsupported', image: null, size: null };
    }
    if (request !== entry.latest) return;
    entry.file = file;
    entry.picture = picture;
    for (const listener of entry.listeners) listener();
  }

  /** Frees the memory of images that were not on screen for the longest time. */
  #forgetUnused(): void {
    const unused = [...this.#entries.values()].filter(
      ({ listeners, picture }) => listeners.size === 0 && picture.image,
    );
    for (const entry of unused.slice(0, Math.max(0, unused.length - MAX_UNUSED))) {
      entry.picture = { status: 'loading', image: null, size: entry.picture.size };
      entry.latest = 0;
    }
  }
}

/**
 * Finds out whether an image file is taller than wide, so that it needs a limit for its height
 * in the document. Returns false for a file that cannot be read; saving it explains why.
 */
export async function isTallFile(data: Uint8Array): Promise<boolean> {
  try {
    if (new TextDecoder('latin1').decode(data.subarray(0, 5)) === '%PDF-') {
      const pdf = await openPdf(data.slice());
      const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
      void pdf.loadingTask.destroy();
      return isTallImage({ width, height });
    }
    const bitmap = await decode(data);
    const isTall = isTallImage(bitmap);
    bitmap.close();
    return isTall;
  } catch {
    return false;
  }
}

/** Reads a PNG or JPG image. */
function decode(bytes: Uint8Array): Promise<ImageBitmap> {
  // Photos can say that they must be turned. LaTeX ignores that, so Reda does too.
  return createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]), {
    imageOrientation: 'none',
  });
}

/** Creates a canvas for an image of this size, but not larger than necessary. */
function canvasFor(width: number, height: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}

const largestScale = (width: number, height: number) =>
  Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);

/** Makes a copy of a PNG or JPG image. */
async function drawImage(bytes: Uint8Array): Promise<Picture> {
  const bitmap = await decode(bytes);
  const { width, height } = bitmap;
  const image = canvasFor(width, height, Math.min(1, largestScale(width, height)));
  const context = image.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, image.width, image.height);
  bitmap.close();
  return { status: 'ready', image, size: { width, height } };
}

/** Draws the first page of a PDF, which is what LaTeX shows. */
async function drawPdf(bytes: Uint8Array): Promise<Picture> {
  const pdf = await openPdf(bytes);
  try {
    const page = await pdf.getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = largestScale(width, height);
    const canvas = canvasFor(width, height, scale);
    await page.render({
      canvas,
      viewport: page.getViewport({ scale }),
      annotationMode: AnnotationMode.DISABLE, // LaTeX leaves out notes and form fields
    }).promise;
    return { status: 'ready', image: canvas, size: { width, height } };
  } finally {
    void pdf.loadingTask.destroy();
  }
}
