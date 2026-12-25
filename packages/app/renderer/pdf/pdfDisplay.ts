/**
 * Shows a PDF with pdf.js.
 *
 * A new version of the same document replaces the old one without flashing or jumping:
 * its visible pages are drawn first, out of sight, and then swapped in at the same scroll
 * position. Only pages near the visible part are drawn, so long documents stay fast.
 *
 * Every drawn page also has its text and its links on top of the picture (pageLayers.ts). The
 * search (pdfSearch.ts) reads the whole document, and this file marks the results on those pages.
 */

import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import {
  copiedText,
  findOnPage,
  rangesOfMatch,
  readDestination,
  wordAt,
  type PdfArea,
  type WordInPdf,
} from '@reda/core/browser';
import { MouseSelection } from './mouseSelection.ts';
import { openPdf } from './openPdf.ts';
import {
  createLayers,
  rangeOf,
  readPieces,
  selectedPart,
  type PageLayers,
  type PdfLink,
} from './pageLayers.ts';
import { PdfSearch, type FoundPlace, type SearchResult } from './pdfSearch.ts';

/** CSS pixels per PDF point at 100 %: a point is 1/72 inch, a CSS pixel 1/96 inch. */
const PIXELS_PER_POINT = 96 / 72;
/** Space around the pages; must match .pdf-pages in styles.css. */
const MARGIN = 12;
/** How far from a piece of text a double-click still counts, in PDF points. */
const CLICK_MARGIN = 8;
/** Space above the target of a link and around a search result, in CSS pixels. */
const JUMP_MARGIN = 12;
const RESULT_MARGIN = 48;
/** A second click that is this quick belongs to the first one, in milliseconds. */
const DOUBLE_CLICK = 600;
/** How many places "Back" remembers. */
const MAX_JUMPS = 50;
/** The names of the marks for search results; see styles.css. */
const MATCHES = 'pdf-match';
const CURRENT_MATCH = 'pdf-match-current';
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
  /** True after following a link, until "Back" has returned to the first place. */
  canGoBack: boolean;
}

/** What the display tells the rest of the window. */
export interface PdfEvents {
  onState: (state: PdfState) => void;
  onDoubleClick: (click: PdfClick) => void;
  /** The results of a search; null when it is closed. */
  onSearch: (result: SearchResult | null) => void;
  /** A click on a web link. The user must agree before it is opened. */
  onWebLink: (address: string) => void;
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
  /** The text and links, as soon as they are there. */
  layers: PageLayers | null;
  /** Ends when they are there; null if nobody asked for them or they were removed again. */
  loading: Promise<void> | null;
}

/** A place in the document that does not depend on the size of the pages. */
interface Position {
  /** Counted from 0. */
  page: number;
  /** From the top left corner of the page to that of the view, in PDF points. */
  x: number;
  y: number;
}

interface Layout {
  element: HTMLDivElement;
  pages: Page[];
  scale: number;
  /** The width of the view that it was made for. */
  width: number;
}

/** A scrollable PDF inside one element of the page. */
export class PdfDisplay {
  readonly #scroller: HTMLElement;
  readonly #events: PdfEvents;
  readonly #search: PdfSearch;
  readonly #selection: MouseSelection;
  // The browser draws these marks itself, so the elements of the text stay as they are and a
  // selection survives a search.
  readonly #matches = new Highlight();
  readonly #currentMatch = new Highlight();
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
  #latestResult = 0;
  /** Where the user was before every link, the last one at the end. */
  #jumps: Position[] = [];
  /** When a link was clicked, in the time of events. */
  #followed = -Infinity;

  constructor(scroller: HTMLElement, events: PdfEvents) {
    this.#scroller = scroller;
    this.#events = events;
    this.#search = new PdfSearch(
      (result) => {
        events.onSearch(result);
        this.#markMatches();
      },
      () => void this.#showCurrentMatch(),
    );
    this.#currentMatch.priority = 1;
    CSS.highlights.set(MATCHES, this.#matches);
    CSS.highlights.set(CURRENT_MATCH, this.#currentMatch);
    this.#selection = new MouseSelection(scroller, () => this.#layout?.pages ?? []);
    scroller.addEventListener('copy', this.#onCopy);
    scroller.addEventListener('dblclick', this.#onDoubleClick);
    scroller.addEventListener('scroll', this.#onScroll, { passive: true });
    this.#resizeObserver = new ResizeObserver(() => {
      if (this.#zoom !== 'fit-width' || !this.#document) return;
      // Only another height: drawing again would change nothing, but take the selection away.
      if (this.#layout?.width === scroller.clientWidth) return;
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
    const loaded = await openPdf(data);
    if (request !== this.#latestLoad) {
      void loaded.loadingTask.destroy();
      return;
    }
    const previous = this.#document;
    this.#document = loaded;
    if (!keepPosition) {
      this.#scroller.scrollTop = 0;
      this.#jumps = [];
      this.#search.forgetPlace();
    }
    await this.#rebuild();
    if (this.#document === loaded) this.#search.setDocument(loaded);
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
    this.#mark(area)?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  /** Puts a mark on a place that fades away, and removes the one before. */
  #mark({ page, x, y, width, height }: PdfArea): HTMLElement | null {
    const target = this.#layout?.pages[page - 1];
    if (!target || !this.#layout) return null;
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
    return marker;
  }

  /** Searches for words and shows the first result from here on. An empty text stops it. */
  find(query: string): void {
    this.#search.find(query, this.#placeInView());
  }

  /** Shows the next search result (1) or the previous one (-1). */
  stepResult(direction: 1 | -1): void {
    this.#search.step(direction);
  }

  /** Removes the marks of the search. */
  closeSearch(): void {
    this.#latestResult++;
    this.#search.close();
  }

  /** Returns to the place before the last link. */
  goBack(): void {
    const position = this.#jumps.pop();
    if (position) this.#scrollTo(position);
    this.#scroller.focus({ preventScroll: true });
    this.#reportState();
  }

  /** Selects the text of the page in view. The browser itself would select the whole window. */
  selectPage(): void {
    const page = this.#layout?.pages[this.#pageInView()];
    if (page?.layers) window.getSelection()?.selectAllChildren(page.layers.text);
  }

  /** Removes the PDF, also one that is still loading. */
  clear(): void {
    this.#search.setDocument(null);
    this.#jumps = [];
    release(this.#layout?.pages ?? []);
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
    this.#scroller.removeEventListener('copy', this.#onCopy);
    this.#selection.destroy();
    CSS.highlights.delete(MATCHES);
    CSS.highlights.delete(CURRENT_MATCH);
  }

  /** Puts the selected text on the clipboard, with the lines and spaces of the PDF. */
  readonly #onCopy = (event: ClipboardEvent) => {
    const selection = window.getSelection();
    if (!this.#layout || !selection || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const pages = this.#layout.pages.filter(({ element }) => range.intersectsNode(element));
    if (pages.length === 0) return;
    event.preventDefault();
    const textOf = (page: Page) => {
      const part = page.layers && selectedPart(page.layers, range);
      return part ? copiedText(page.layers!.pieces, part.from, part.to) : '';
    };
    if (pages.every((page) => page.layers)) {
      event.clipboardData?.setData('text/plain', pages.map(textOf).filter(Boolean).join('\n'));
      return;
    }
    // Pages in the middle of a long selection may never have been in view. Their text is read
    // now, which is too late for this event, so the clipboard is written directly.
    void Promise.all(
      pages.map(async (page) =>
        page.layers ? textOf(page) : copiedText((await readPieces(page.proxy)).pieces),
      ),
    )
      .then((texts) => navigator.clipboard.writeText(texts.filter(Boolean).join('\n')))
      .catch((error: unknown) => console.error('The text could not be copied', error));
  };

  readonly #onScroll = () => {
    this.#drawVisible();
    this.#reportState();
  };

  readonly #onDoubleClick = (event: MouseEvent) => {
    if (!this.#layout) return;
    // The first click followed a link, so the second one hit whatever came under the mouse.
    if (event.timeStamp - this.#followed < DOUBLE_CLICK) return;
    const { pages, scale } = this.#layout;
    const index = pages.findIndex(({ element }) => element.contains(event.target as Node));
    const page = pages[index];
    if (!page) return;
    const box = page.element.getBoundingClientRect();
    const x = (event.clientX - box.left) / (scale * PIXELS_PER_POINT);
    const y = (event.clientY - box.top) / (scale * PIXELS_PER_POINT);
    void clickedWord(page.proxy, x, y)
      .catch(() => null) // the line alone is also useful
      .then((word) => this.#events.onDoubleClick({ page: index + 1, x, y, word }));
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

    const width = this.#scroller.clientWidth;
    const element = document.createElement('div');
    element.className = 'pdf-pages';
    const pages = proxies.map((proxy): Page => {
      const { width, height } = proxy.getViewport({ scale: scale * PIXELS_PER_POINT });
      const pageElement = document.createElement('div');
      pageElement.className = 'pdf-page';
      pageElement.style.width = `${width}px`;
      pageElement.style.height = `${height}px`;
      element.append(pageElement);
      return { proxy, element: pageElement, task: null, drawn: false, layers: null, loading: null };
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
    await Promise.all(visible.flatMap((page) => [draw(page, scale), this.#addLayers(page, scale)]));
    if (request !== this.#latestLayout) {
      release(pages);
      return;
    }

    release(this.#layout?.pages ?? []);
    this.#layout = { element, pages, scale, width };
    this.#scroller.replaceChildren(element);
    this.#scroller.scrollTop = top;
    if (this.#highlighted) this.highlight(this.#highlighted);
    this.#markMatches();
    this.#drawVisible();
    this.#reportState();
  }

  /** Puts the text and the links on a page, unless that already happened. */
  #addLayers(page: Page, scale: number): Promise<void> {
    if (page.loading) return page.loading;
    const viewport = page.proxy.getViewport({ scale: scale * PIXELS_PER_POINT });
    const loading = createLayers(page.proxy, viewport, (link) => void this.#follow(link)).then(
      (layers) => {
        // The page may have been removed in the meantime.
        if (page.loading !== loading) return;
        page.layers = layers;
        page.element.append(layers.text, layers.links);
        if (this.#layout?.pages.includes(page)) this.#markMatches();
      },
      (error: unknown) => {
        // The picture alone is also useful.
        if (page.loading === loading) console.error('The text of a PDF page is missing', error);
      },
    );
    page.loading = loading;
    return loading;
  }

  /** Marks the search results on all pages that have their text. */
  #markMatches(): void {
    this.#matches.clear();
    this.#currentMatch.clear();
    const { query, current } = this.#search;
    if (!query.trim() || !this.#layout) return;
    for (const [index, { layers }] of this.#layout.pages.entries()) {
      if (!layers) continue;
      for (const match of findOnPage(layers.words, query)) {
        const isCurrent = current?.page === index && current.start === match.start;
        for (const part of rangesOfMatch(layers.words, match)) {
          const range = rangeOf(layers, part);
          if (range) (isCurrent ? this.#currentMatch : this.#matches).add(range);
        }
      }
    }
  }

  /** Scrolls to the current search result, unless it is in view already. */
  async #showCurrentMatch(): Promise<void> {
    const request = ++this.#latestResult;
    const place = this.#search.current;
    const page = place && this.#layout?.pages[place.page];
    if (!place || !page || !this.#layout) return;
    // The exact place is only known when the text is on the page.
    await this.#addLayers(page, this.#layout.scale);
    if (request !== this.#latestResult) return;
    this.#markMatches();
    const [first] = this.#currentMatch;
    if (!first) return;
    const range = document.createRange();
    range.setStart(first.startContainer, first.startOffset);
    range.setEnd(first.endContainer, first.endOffset);
    const box = range.getBoundingClientRect();
    const view = this.#scroller.getBoundingClientRect();
    if (box.top < view.top + RESULT_MARGIN || box.bottom > view.bottom - RESULT_MARGIN) {
      this.#scroller.scrollTop += (box.top + box.bottom - view.top - view.bottom) / 2;
    }
    if (box.left < view.left || box.right > view.right) {
      this.#scroller.scrollLeft += (box.left + box.right - view.left - view.right) / 2;
    }
    // Also without scrolling, because this page may have no picture yet.
    this.#drawVisible();
  }

  /** Follows a link of the PDF. */
  async #follow(link: PdfLink): Promise<void> {
    this.#followed = performance.now();
    // The link can disappear with its page, and the keyboard must still work.
    this.#scroller.focus({ preventScroll: true });
    if (link.kind === 'web') {
      this.#events.onWebLink(link.address);
      return;
    }
    const pdf = this.#document;
    if (!pdf) return;
    let index: number;
    let place;
    try {
      const { destination } = link;
      place = readDestination(
        typeof destination === 'string' ? await pdf.getDestination(destination) : destination,
      );
      if (!place) return;
      index =
        typeof place.page === 'number'
          ? place.page
          : await pdf.getPageIndex(place.page as Parameters<typeof pdf.getPageIndex>[0]);
    } catch {
      return; // the link is damaged and leads nowhere
    }
    const target = this.#layout?.pages[index];
    // A new version may have come while pdf.js looked for the place.
    if (!target || !this.#layout || this.#document !== pdf) return;

    const viewport = target.proxy.getViewport({ scale: 1 });
    // A link without a height means the top of the page.
    const [x, y] = viewport.convertToViewportPoint(
      place.left ?? 0,
      place.top ?? target.proxy.view[3] ?? 0,
    ) as [number, number];
    const before = this.#position();
    const { scrollTop, scrollLeft } = this.#scroller;
    const factor = this.#layout.scale * PIXELS_PER_POINT;
    const view = this.#scroller.getBoundingClientRect();
    const box = target.element.getBoundingClientRect();
    // To the side only if the place would be hidden, because lines are easier to read whole.
    const side = box.left + x * factor - view.left;
    const isHidden = place.left !== null && (side < 0 || side > view.width * 0.8);
    const down = box.top + y * factor - view.top;
    // A footnote is often in view already. Then the mark is enough, and the page stands still.
    const isInView = down >= 0 && down < view.height * 0.85;
    this.#scroller.scrollBy(isHidden ? side - JUMP_MARGIN : 0, isInView ? 0 : down - JUMP_MARGIN);
    if (this.#scroller.scrollTop !== scrollTop || this.#scroller.scrollLeft !== scrollLeft) {
      this.#jumps = [...this.#jumps, before].slice(-MAX_JUMPS);
    }
    this.#drawVisible();
    this.#reportState();
    // Near the end of the document the place cannot be at the top, so it gets a mark.
    if (place.top !== null) this.#mark({ page: index + 1, x, y, width: 60, height: 12 });
  }

  /** The page at the top of the view, counted from 0. */
  #pageInView(): number {
    const { top } = this.#scroller.getBoundingClientRect();
    const pages = this.#layout?.pages ?? [];
    const index = pages.findIndex(({ element }) => element.getBoundingClientRect().bottom > top);
    return Math.max(index, 0);
  }

  /** The place that is at the top left corner of the view now. */
  #position(): Position {
    const page = this.#pageInView();
    const box = this.#layout!.pages[page]!.element.getBoundingClientRect();
    const view = this.#scroller.getBoundingClientRect();
    const factor = this.#layout!.scale * PIXELS_PER_POINT;
    return { page, x: (view.left - box.left) / factor, y: (view.top - box.top) / factor };
  }

  /** Scrolls so that a place is at the top left corner of the view. */
  #scrollTo({ page, x, y }: Position): void {
    if (!this.#layout) return;
    const { pages, scale } = this.#layout;
    // A new version of the document can have fewer pages.
    const box = pages[Math.min(page, pages.length - 1)]?.element.getBoundingClientRect();
    if (!box) return;
    const view = this.#scroller.getBoundingClientRect();
    const factor = scale * PIXELS_PER_POINT;
    this.#scroller.scrollBy(box.left - view.left + x * factor, box.top - view.top + y * factor);
    this.#drawVisible();
  }

  /** The first text in view, where a search begins. */
  #placeInView(): FoundPlace {
    const page = this.#pageInView();
    const layers = this.#layout?.pages[page]?.layers;
    if (!layers) return { page, start: 0 };
    const { top } = this.#scroller.getBoundingClientRect();
    const piece = layers.spans.findIndex(
      (span) => span.isConnected && span.getBoundingClientRect().bottom > top,
    );
    return { page, start: Math.max(layers.words.pieces.indexOf(piece), 0) };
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
        void this.#addLayers(page, this.#layout.scale);
      } else if (distance > 4 * view.height && (page.drawn || page.task || page.loading)) {
        page.task?.cancel();
        page.task = null;
        page.drawn = false;
        if (page.layers && isSelected(page.element)) {
          // Without its text, the selection would shrink. The picture needs far more memory.
          page.element.querySelector('canvas')?.remove();
        } else {
          release([page]);
          page.element.replaceChildren();
        }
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
    this.#events.onState({
      page: Math.max(index, 0) + 1,
      pageCount: pages.length,
      scale,
      canGoBack: this.#jumps.length > 0,
    });
  }
}

/** Stops the work on pages that are no longer shown, and forgets their text. */
function release(pages: Page[]): void {
  for (const page of pages) {
    page.task?.cancel();
    page.layers = null;
    page.loading = null;
  }
}

/** True if text in this element is selected. */
function isSelected(element: HTMLElement): boolean {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(element);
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
