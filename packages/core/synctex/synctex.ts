/**
 * Reads SyncTeX data: which place in the PDF was made by which line of the source.
 *
 * The compiler writes it next to the PDF as compressed text. Each record is a box, a space
 * or a formula with its file, line and place on the page. The format is described in the
 * manual page synctex(5). Only the parts that Reda needs are read.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

/** A rectangle on a page, in PDF points from the top left corner. */
export interface PdfArea {
  /** Counted from 1. */
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A line in a source file. */
export interface SourceLine {
  /** Full path. */
  file: string;
  /** Counted from 1. */
  line: number;
}

interface SyncRecord {
  input: number;
  line: number;
  x: number;
  /** Height of the line the text stands on. */
  y: number;
}

interface Box extends SyncRecord {
  width: number;
  /** Size above and below y. */
  height: number;
  depth: number;
}

interface Page {
  boxes: Box[];
  points: SyncRecord[];
}

/** TeX counts 72.27 points per inch, PDF counts 72. A scaled point is 1/65536 TeX point. */
const PDF_POINTS_PER_UNIT = 72 / 72.27 / 65536;
/** Clicks this close to a line still count, in points. */
const CLICK_MARGIN = 12;

/** The SyncTeX data of one PDF. */
export class SyncTex {
  readonly #files = new Map<number, string>();
  readonly #pages: Page[] = [];

  /**
   * @param text The uncompressed data.
   * @param folder Folder of the main document; relative file names start there.
   */
  constructor(text: string, folder: string) {
    let unit = 1;
    let magnification = 1000;
    let offsetX = 0;
    let offsetY = 0;
    let page: Page | null = null;
    const toPoints = (value: string | undefined) =>
      Number(value ?? 0) * unit * (magnification / 1000) * PDF_POINTS_PER_UNIT;

    for (const line of text.split('\n')) {
      if (!page) {
        const setting = /^(Unit|Magnification|X Offset|Y Offset):(-?\d+)/.exec(line);
        if (setting) {
          const value = Number(setting[2]);
          if (setting[1] === 'Unit') unit = value;
          else if (setting[1] === 'Magnification') magnification = value;
          else if (setting[1] === 'X Offset') offsetX = value;
          else offsetY = value;
          continue;
        }
      }
      // Included files can also be announced in the middle of the pages.
      const input = /^Input:(\d+):(.+)$/.exec(line);
      if (input?.[2]) {
        this.#files.set(Number(input[1]), path.resolve(folder, input[2].trim()));
        continue;
      }
      if (line.startsWith('{')) {
        page = { boxes: [], points: [] };
        this.#pages[Number(line.slice(1)) - 1] = page;
        continue;
      }
      if (line.startsWith('}')) {
        page = null;
        continue;
      }
      const record =
        /^([[(vhxkg$r])(\d+),(\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/.exec(
          line,
        );
      if (!page || !record) continue;
      const point = {
        input: Number(record[2]),
        line: Number(record[3]),
        x: toPoints(record[4]) + offsetX,
        y: toPoints(record[5]) + offsetY,
      };
      if ('xkg$'.includes(record[1]!)) page.points.push(point);
      else if (record[1] === '(' || record[1] === 'h') {
        const width = toPoints(record[6]);
        if (width <= 0) continue;
        page.boxes.push({
          ...point,
          width,
          height: toPoints(record[7]),
          depth: toPoints(record[8]),
        });
      }
    }
  }

  /**
   * Finds the source of a place in the PDF.
   *
   * @param isWanted Says which files count, because page numbers and similar parts come
   *   from LaTeX's own files.
   */
  sourceAt(
    pageNumber: number,
    x: number,
    y: number,
    isWanted: (file: string) => boolean,
  ): SourceLine | null {
    const page = this.#pages[pageNumber - 1];
    if (!page) return null;
    const isFromUser = ({ input }: SyncRecord) => {
      const file = this.#files.get(input);
      return file !== undefined && isWanted(file);
    };

    // The smallest box around the click is the line of text, or a part of it.
    const line = page.boxes
      .filter((box) => isFromUser(box) && distanceTo(box, x, y) <= CLICK_MARGIN)
      .sort(
        (a, b) =>
          distanceTo(a, x, y) - distanceTo(b, x, y) ||
          a.width * (a.height + a.depth) - b.width * (b.height + b.depth),
      )[0];
    if (!line) return null;
    // A paragraph can have many source lines. The spaces between the words know theirs.
    const nearest = page.points
      .filter(
        (point) =>
          isFromUser(point) &&
          point.x >= line.x - 1 &&
          point.x <= line.x + line.width + 1 &&
          point.y >= line.y - line.height - 1 &&
          point.y <= line.y + line.depth + 1,
      )
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    const { input, line: number } = nearest ?? line;
    return { file: this.#files.get(input)!, line: number };
  }

  /** Finds where a source line is in the PDF, or the nearest line that made something. */
  areaOf(file: string, line: number): PdfArea | null {
    const inputs = new Set<number>();
    for (const [input, name] of this.#files) if (isSamePath(name, file)) inputs.add(input);

    let best: { page: number; point: SyncRecord; distance: number } | null = null;
    this.#pages.forEach((page, index) => {
      for (const point of page.points) {
        if (!inputs.has(point.input)) continue;
        // Commands without output belong to the text after them rather than before.
        const difference = point.line - line;
        const distance = difference >= 0 ? difference : -difference + 0.5;
        if (!best || distance < best.distance) best = { page: index + 1, point, distance };
      }
    });
    if (!best) return null;
    const { page, point } = best as { page: number; point: SyncRecord };
    const box = this.#pages
      [page - 1]!.boxes.filter((candidate) => distanceTo(candidate, point.x, point.y) <= 1)
      .sort((a, b) => a.width * (a.height + a.depth) - b.width * (b.height + b.depth))[0];
    if (!box) return { page, x: point.x, y: point.y - 10, width: 10, height: 12 };
    return {
      page,
      x: box.x,
      y: box.y - box.height,
      width: box.width,
      height: box.height + box.depth,
    };
  }
}

/** How far a place is outside a box; 0 inside it. */
function distanceTo(box: Box, x: number, y: number): number {
  const horizontal = Math.max(box.x - x, x - (box.x + box.width), 0);
  const vertical = Math.max(box.y - box.height - y, y - (box.y + box.depth), 0);
  return Math.hypot(horizontal, vertical);
}

/** Windows does not distinguish upper and lower case in file names. */
function isSamePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Reads the SyncTeX data that belongs to a PDF.
 *
 * @param folder Folder of the main document.
 * @returns Null if there is none.
 */
export async function readSyncTex(pdfPath: string, folder: string): Promise<SyncTex | null> {
  try {
    const data = await fs.readFile(pdfPath.replace(/\.pdf$/i, '.synctex.gz'));
    return new SyncTex((await promisify(gunzip)(data)).toString('utf8'), folder);
  } catch {
    return null;
  }
}
