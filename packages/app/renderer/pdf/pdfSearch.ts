/**
 * Searches all pages of a PDF, without drawing them.
 *
 * The pages are read one after another, starting at the one in view, so that the first result
 * appears at once also in a long document and the window never stands still.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { findOnPage, readPageText, type PageText, type TextMatch } from '@reda/core/browser';
import { readPieces } from './pageLayers.ts';

/** What the search field shows. */
export interface SearchResult {
  /** How many places were found so far. */
  count: number;
  /** Which one is the current one, counted from 1; 0 if there is none. */
  number: number;
  /** False while pages are still being read. */
  isComplete: boolean;
}

/** A result: the page, counted from 0, and the start in its text. */
export interface FoundPlace {
  page: number;
  start: number;
}

/** How long the search may work before the window gets a turn, in milliseconds. */
const SLICE = 12;

/** Lets the window draw and react to keys. */
const giveTurn = () => new Promise((resolve) => setTimeout(resolve));

export class PdfSearch {
  readonly #onResult: (result: SearchResult | null) => void;
  readonly #onCurrent: () => void;
  #pdf: PDFDocumentProxy | null = null;
  #texts: (PageText | undefined)[] = [];
  #query = '';
  #matches: (TextMatch[] | undefined)[] = [];
  #current: FoundPlace | null = null;
  /** Where the next search starts: the last result, so that typing on does not jump away. */
  #start: FoundPlace | null = null;
  #isComplete = true;
  /** Counts the searches, so that an old one stops. */
  #latest = 0;

  /**
   * @param onResult Gets what the search field shows; null when the search is closed.
   * @param onCurrent Called when the user should see another result.
   */
  constructor(onResult: (result: SearchResult | null) => void, onCurrent: () => void) {
    this.#onResult = onResult;
    this.#onCurrent = onCurrent;
  }

  get query(): string {
    return this.#query;
  }

  /** The result that is marked more strongly. */
  get current(): FoundPlace | null {
    return this.#current;
  }

  /** Searches in another PDF from now on. An open search continues there, without scrolling. */
  setDocument(pdf: PDFDocumentProxy | null): void {
    this.#latest++;
    this.#pdf = pdf;
    this.#texts = [];
    if (!pdf) {
      this.#matches = [];
      this.#current = null;
      this.#start = null;
    }
    if (this.#query) void this.#search(true);
  }

  /** Forgets where the last search was, because another document is shown. */
  forgetPlace(): void {
    this.#start = null;
    this.#current = null;
  }

  /**
   * Looks for other words.
   *
   * @param from Where to begin if there was no search yet.
   */
  find(query: string, from: FoundPlace): void {
    this.#latest++;
    this.#query = query;
    this.#start ??= from;
    if (query.trim()) {
      void this.#search(false);
      return;
    }
    this.#matches = [];
    this.#current = null;
    this.#isComplete = true;
    this.#onResult(null);
  }

  /** Ends the search and frees its memory. */
  close(): void {
    this.find('', { page: 0, start: 0 });
    this.#texts = [];
    this.#start = null;
  }

  /** Goes to the next result (1) or the previous one (-1), and around at the end. */
  step(direction: 1 | -1): void {
    if (!this.#current) return;
    const { page, start } = this.#current;
    const index = (this.#matches[page] ?? []).findIndex((match) => match.start === start);
    let next = this.#matches[page]?.[index + direction];
    let nextPage = page;
    const pageCount = this.#matches.length;
    for (let moved = 0; !next && moved < pageCount; moved++) {
      nextPage = (nextPage + direction + pageCount) % pageCount;
      next = this.#matches[nextPage]?.at(direction === 1 ? 0 : -1);
    }
    if (!next) return;
    this.#setCurrent({ page: nextPage, start: next.start });
    this.#report();
    this.#onCurrent();
  }

  #setCurrent(place: FoundPlace): void {
    this.#current = place;
    this.#start = place;
  }

  #report(): void {
    let count = 0;
    let number = 0;
    for (const [page, matches = []] of this.#matches.entries()) {
      if (page === this.#current?.page) {
        number = count + matches.findIndex(({ start }) => start === this.#current?.start) + 1;
      }
      count += matches.length;
    }
    this.#onResult({ count, number, isComplete: this.#isComplete });
  }

  /**
   * Reads and searches all pages.
   *
   * @param isUpdate True for a new version of the same document: what is shown stays until all
   *   pages are done, and the nearest result becomes the current one.
   */
  async #search(isUpdate: boolean): Promise<void> {
    const pdf = this.#pdf;
    if (!pdf) return;
    const request = this.#latest;
    const query = this.#query;
    const pageCount = pdf.numPages;
    const origin = this.#start ?? { page: 0, start: 0 };
    const first = Math.min(origin.page, pageCount - 1);
    const found: (TextMatch[] | undefined)[] = Array(pageCount).fill(undefined);
    let current: FoundPlace | null = null;
    if (!isUpdate) {
      this.#matches = found;
      this.#current = null;
      this.#isComplete = false;
    }

    let turn = performance.now();
    let reported = turn;
    try {
      for (let step = 0; step < pageCount; step++) {
        const page = (first + step) % pageCount;
        let text = this.#texts[page];
        if (!text) {
          const { pieces } = await readPieces(await pdf.getPage(page + 1));
          if (request !== this.#latest) return;
          text = readPageText(pieces);
          this.#texts[page] = text;
        }
        const matches = findOnPage(text, query);
        found[page] = matches;
        if (!current) {
          const match = this.#firstOf(matches, page, origin, isUpdate);
          if (match) {
            current = { page, start: match.start };
            if (!isUpdate) {
              this.#setCurrent(current);
              this.#report();
              this.#onCurrent();
            }
          }
        }
        if (performance.now() - turn < SLICE) continue;
        if (!isUpdate && performance.now() - reported > 100) {
          this.#report();
          reported = performance.now();
        }
        await giveTurn();
        if (request !== this.#latest) return;
        turn = performance.now();
      }
    } catch (error) {
      // Reading stops with an error when the PDF was closed in the meantime.
      if (request !== this.#latest) return;
      console.error('A PDF page could not be searched', error);
    }
    // Everything after the origin has nothing, so it goes on at the top of the same page.
    const before = found[first]?.[0];
    if (!current && before) current = { page: first, start: before.start };
    const isNew = !isUpdate && !this.#current && current !== null;
    this.#matches = found;
    this.#isComplete = true;
    if (current && (isUpdate || isNew)) this.#setCurrent(current);
    else if (!current) this.#current = null;
    this.#report();
    if (isNew) this.#onCurrent();
  }

  /** Returns the result to start with, if it is on this page. */
  #firstOf(
    matches: TextMatch[],
    page: number,
    origin: FoundPlace,
    isUpdate: boolean,
  ): TextMatch | undefined {
    if (page !== origin.page) return matches[0];
    if (!isUpdate) return matches.find(({ start }) => start >= origin.start);
    const distance = (match: TextMatch) => Math.abs(match.start - origin.start);
    return matches.reduce<TextMatch | undefined>(
      (best, match) => (best && distance(best) <= distance(match) ? best : match),
      undefined,
    );
  }
}
