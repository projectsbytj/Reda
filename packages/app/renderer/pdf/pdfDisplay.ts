/**
 * Shows a PDF with pdf.js.
 *
 * A new version of the same document replaces the old one without flashing or jumping:
 * its visible pages are drawn first, out of sight, and then swapped in at the same scroll
 * position. Only pages near the visible part are drawn, so long documents stay fast.
 */

import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist';
import { wordAt, type PdfArea, type WordInPdf } from '@reda/core/browser';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Reading PDFs is slow work, so pdf.js does it in a background worker.
GlobalWorkerOptions.workerSrc = workerUrl;

/** pdf.js's data files for special fonts and images; see electron.vite.config.ts. */
const DATA = new URL('pdfjs/', document.baseURI).href;

/** CSS pixels per PDF point at 100 %: a point is 1/72 inch, a CSS pixel 1/96 inch. */
const PIXELS_PER_POINT = 96 / 72;
/** Space around the pages; must match .pdf-pages in styles.css. */
const MARGIN = 12;
/** How far from a piece of text a double-click still counts, in PDF points. */
const CLICK_MARGIN = 8;
const MIN_SCALE = 0.25;
const MAX_SCALE = 5;

/** Page size: fit the window, or a fixed scale where 1 is 100 %. */
export type Zoom = 'fit-width' | number;

/** What the toolbar shows. */
export interface PdfState {
  page: number;
  pageCount: number;
  /** The scale in use, also when the zoom is "fit-width". */
  scale: number;
}

/** A double-click on a page, in PDF points from its top left corner. */
export interface PdfClick {
  page: number;
  x: number;
  y: number;
  word: WordInPdf | null;
}

interface Page {
  proxy: PDFPageProxy;
  element: HTMLDivElement;
  task: RenderTask | null;
  drawn: boolean;
}

interface Layout {
  element: HTMLDivElement;
  pages: Page[];
  scale: number;
}

/** A scrollable PDF inside one element of the page. */
export class PdfDisplay {
  readonly #scroller: HTMLElement;
  readonly #onState: (state: PdfState) => void;
  readonly #onClick: (click: PdfClick) => void;
  readonly #resizeObserver: ResizeObserver;
  #document: PDFDocumentProxy | null = null;
  #layout: Layout | null = null;
  /**
   * The place that is marked, or will be as soon as the first pages are there. Pages drawn
   * again in the meantime, for example in a new size, get the mark too.
   */
  #highlighted: PdfArea | null = null;
  #zoom: Zoom = 'fit-width';
  #resizeTimer: ReturnType<typeof setTimeout> | undefined;
  // Count requests, so that a slow old one cannot replace a newer one. Loading and layout
  // are counted apart: a resize while a PDF loads must not cancel the loading.
  #latestLoad = 0;
  #latestLayout = 0;

  constructor(
    scroller: HTMLElement,
    onState: (state: PdfState) => void,
    onDoubleClick: (click: PdfClick) => void,
  ) {
    this.#scroller = scroller;
    this.#onState = onState;
    this.#onClick = onDoubleClick;
    scroller.addEventListener('dblclick', this.#onDoubleClick);
    scroller.addEventListener('scroll', this.#onScroll, { passive: true });
    this.#resizeObserver = new ResizeObserver(() => {
      if (this.#zoom !== 'fit-width' || !this.#document) return;
      // Dragging the border fires many times; draw once it stops.
      clearTimeout(this.#resizeTimer);
      this.#resizeTimer = setTimeout(() => void this.#rebuild(), 100);
    });
    this.#resizeObserver.observe(scroller);
  }

  /**
   * Shows a PDF.
   *
   * @param data Contents of the file. pdf.js takes it over, so pass a copy.
   * @param keepPosition True for a new version of the same document.
   */
  async show(data: Uint8Array, keepPosition: boolean): Promise<void> {
    const request = ++this.#latestLoad;
    const loaded = await getDocument({
      data,
      cMapUrl: `${DATA}cmaps/`,
      iccUrl: `${DATA}iccs/`,
      standardFontDataUrl: `${DATA}standard_fonts/`,
      wasmUrl: `${DATA}wasm/`,
    }).promise;
    if (request !== this.#latestLoad) {
      void loaded.loadingTask.destroy();
      return;
    }
    const previous = this.#document;
    this.#document = loaded;
    if (!keepPosition) this.#scroller.scrollTop = 0;
    await this.#rebuild();
    // Only now, because the old pages stayed visible until here.
    void previous?.loadingTask.destroy();
  }

  /** Changes the page size and keeps the same part of the document in view. */
  async setZoom(zoom: Zoom): Promise<void> {
    this.#zoom = zoom === 'fit-width' ? zoom : Math.min(Math.max(zoom, MIN_SCALE), MAX_SCALE);
    await this.#rebuild();
  }

  /** Scrolls to a place and marks it for a moment. */
  highlight(area: PdfArea): void {
    this.#highlighted = area;
    if (!this.#layout) return;
    const { page, x, y, width, height } = area;
    const target = this.#layout.pages[page - 1];
    if (!target) return;
    const factor = this.#layout.scale * PIXELS_PER_POINT;
    const marker = document.createElement('div');
    marker.className = 'pdf-highlight';
    marker.style.left = `${(x - 3) * factor}px`;
    marker.style.top = `${(y - 2) * factor}px`;
    marker.style.width = `${(width + 6) * factor}px`;
    marker.style.height = `${(height + 4) * factor}px`;
    for (const old of this.#scroller.querySelectorAll('.pdf-highlight')) old.remove();
    target.element.append(marker);
    marker.addEventListener('animationend', () => {
      marker.remove();
      this.#highlighted = null;
    });
    marker.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  /** Removes the PDF, also one that is still loading. */
  clear(): void {
    this.#latestLoad++;
    this.#latestLayout++;
    clearTimeout(this.#resizeTimer);
    this.#scroller.replaceChildren();
    void this.#document?.loadingTask.destroy();
    this.#document = null;
    this.#layout = null;
    this.#highlighted = null;
  }

  /** Removes the PDF and stops listening. */
  destroy(): void {
    this.clear();
    this.#resizeObserver.disconnect();
    this.#scroller.removeEventListener('scroll', this.#onScroll);
    this.#scroller.removeEventListener('dblclick', this.#onDoubleClick);
  }

  readonly #onScroll = () => {
    this.#drawVisible();
    this.#reportState();
  };

  readonly #onDoubleClick = (event: MouseEvent) => {
    if (!this.#layout) return;
    const { pages, scale } = this.#layout;
    const index = pages.findIndex(({ element }) => element.contains(event.target as Node));
    const page = pages[index];
    if (!page) return;
    const box = page.element.getBoundingClientRect();
    const x = (event.clientX - box.left) / (scale * PIXELS_PER_POINT);
    const y = (event.clientY - box.top) / (scale * PIXELS_PER_POINT);
    void clickedWord(page.proxy, x, y)
      .catch(() => null) // the line alone is also useful
      .then((word) => this.#onClick({ page: index + 1, x, y, word }));
  };

  /** Creates all pages in the right size, draws the visible ones and shows them. */
  async #rebuild(): Promise<void> {
    const pdf = this.#document;
    if (!pdf) return;
    const request = ++this.#latestLayout;
    const proxies = await Promise.all(
      Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)),
    );
    if (request !== this.#latestLayout) return;

    const widest = Math.max(...proxies.map((page) => page.getViewport({ scale: 1 }).width));
    const scale =
      this.#zoom === 'fit-width'
        ? Math.max(
            (this.#scroller.clientWidth - 2 * MARGIN) / (widest * PIXELS_PER_POINT),
            MIN_SCALE,
          )
        : this.#zoom;

    const element = document.createElement('div');
    element.className = 'pdf-pages';
    const pages = proxies.map((proxy): Page => {
      const { width, height } = proxy.getViewport({ scale: scale * PIXELS_PER_POINT });
      const pageElement = document.createElement('div');
      pageElement.className = 'pdf-page';
      pageElement.style.width = `${width}px`;
      pageElement.style.height = `${height}px`;
      element.append(pageElement);
      return { proxy, element: pageElement, task: null, drawn: false };
    });

    // Where the new layout must be scrolled to, so that the same text stays in view.
    const oldScale = this.#layout?.scale ?? scale;
    const top = this.#scroller.scrollTop * (scale / oldScale);

    // Draw the pages that will be visible before anything on the screen changes.
    let offset = MARGIN;
    const visible = pages.filter((page) => {
      const height = parseFloat(page.element.style.height);
      const isVisible = offset + height > top && offset < top + this.#scroller.clientHeight;
      offset += height + MARGIN;
      return isVisible;
    });
    await Promise.all(visible.map((page) => draw(page, scale)));
    if (request !== this.#latestLayout) return;

    for (const page of this.#layout?.pages ?? []) page.task?.cancel();
    this.#layout = { element, pages, scale };
    this.#scroller.replaceChildren(element);
    this.#scroller.scrollTop = top;
    if (this.#highlighted) this.highlight(this.#highlighted);
    this.#drawVisible();
    this.#reportState();
  }

  /** Draws the pages in and near view, and frees the memory of those far away. */
  #drawVisible(): void {
    if (!this.#layout) return;
    const view = this.#scroller.getBoundingClientRect();
    for (const page of this.#layout.pages) {
      const box = page.element.getBoundingClientRect();
      const distance = Math.max(view.top - box.bottom, box.top - view.bottom, 0);
      if (distance < view.height) {
        void draw(page, this.#layout.scale);
      } else if (distance > 4 * view.height && (page.drawn || page.task)) {
        page.task?.cancel();
        page.task = null;
        page.drawn = false;
        page.element.replaceChildren();
      }
    }
  }

  #reportState(): void {
    if (!this.#layout) return;
    const { pages, scale } = this.#layout;
    const view = this.#scroller.getBoundingClientRect();
    const middle = view.top + view.height / 2;
    // The current page is the last one that starts above the middle of the view.
    const index = pages.findLastIndex(
      ({ element }) => element.getBoundingClientRect().top <= middle,
    );
    this.#onState({ page: Math.max(index, 0) + 1, pageCount: pages.length, scale });
  }
}

/** Finds the word at a place on a page. */
async function clickedWord(page: PDFPageProxy, x: number, y: number): Promise<WordInPdf | null> {
  const { items } = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  // The nearest piece of text, because a click between two lines is also meant for one.
  let nearest: { index: number; text: string; left: number; width: number } | null = null;
  let shortest = CLICK_MARGIN;
  for (const [index, item] of items.entries()) {
    if (!('str' in item) || !item.str.trim() || item.width <= 0) continue;
    const [left, baseline] = viewport.convertToViewportPoint(
      Number(item.transform[4]),
      Number(item.transform[5]),
    ) as [number, number];
    const distance = Math.hypot(
      Math.max(left - x, x - left - item.width, 0),
      Math.max(baseline - item.height * 0.8 - y, y - baseline - item.height * 0.2, 0),
    );
    if (distance >= shortest) continue;
    shortest = distance;
    nearest = { index, text: item.str, left, width: item.width };
  }
  if (!nearest) return null;

  // Letters have different widths, so measure the text instead of counting letters.
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return null;
  context.font = '20px serif';
  const { index, text, left, width } = nearest;
  const widthOf = (length: number) => context.measureText(text.slice(0, length)).width;
  const wanted = ((x - left) / width) * widthOf(text.length);
  let position = 0;
  while (position < text.length && widthOf(position + 1) < wanted) position++;
  const word = wordAt(text, position);
  if (!word) return null;
  // Some PDFs store every word separately; then the neighbours are the items around it.
  const textOf = (from: number, to: number) =>
    items
      .slice(Math.max(from, 0), to)
      .map((part) => ('str' in part ? part.str : ''))
      .join(' ');
  return {
    before: `${textOf(index - 8, index)} ${word.before}`,
    word: word.word,
    after: `${word.after} ${textOf(index + 1, index + 9)}`,
  };
}

/** Draws one page, unless that already happened. */
async function draw(page: Page, scale: number): Promise<void> {
  if (page.drawn || page.task) return;
  const canvas = document.createElement('canvas');
  // Screens with more physical pixels than CSS pixels need a larger canvas to be sharp.
  const viewport = page.proxy.getViewport({
    scale: scale * PIXELS_PER_POINT * window.devicePixelRatio,
  });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const task = page.proxy.render({ canvas, viewport });
  page.task = task;
  try {
    await task.promise;
    page.drawn = true;
    // Everything else on the page, such as a marker, stays on top.
    page.element.querySelector('canvas')?.remove();
    page.element.prepend(canvas);
  } catch (error) {
    // Cancelling is normal, for example when a newer version arrives.
    if (!(error instanceof Error && error.name === 'RenderingCancelledException')) {
      console.error('A PDF page could not be drawn', error);
    }
  } finally {
    if (page.task === task) page.task = null;
  }
}
