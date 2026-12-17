/**
 * Places in the PDF and in the source, and finding the exact word of a double-click.
 *
 * This file has no Node.js parts, so the interface can use it too.
 */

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
  file: string;
  /** Counted from 1. */
  line: number;
}

/** A word in the PDF with the text around it, which tells equal words apart. */
export interface WordInPdf {
  before: string;
  word: string;
  after: string;
}

/** How many lines around the expected one may contain the word. */
const LINES_AROUND = 2;
/** How many neighbouring words are compared. */
const NEIGHBOURS = 4;
/** The word itself counts more than everything around it together. */
const EXACT_WORD = 20;
/** Without the word itself, this many signs must agree. */
const ENOUGH = 4;

/** Splits text into words. NFKC turns the single character "ﬁ" into "fi", for example. */
const wordsOf = (text: string) => text.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [];

/** Returns the word at a place in a text, with the text around it. */
export function wordAt(text: string, position: number): WordInPdf | null {
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const end = match.index + match[0].length;
    if (match.index <= position && position <= end) {
      return { before: text.slice(0, match.index), word: match[0], after: text.slice(end) };
    }
  }
  return null;
}

/**
 * Finds a word from the PDF in the source.
 *
 * SyncTeX only knows lines, and in LaTeX one line is often a complete paragraph. The PDF can
 * be older than the text, and splits words at the end of a line. If the exact word is not
 * there, the words around it decide.
 *
 * @param line The line that SyncTeX gave, counted from 1.
 * @returns The position in the text, or null if the word is not there.
 */
export function findWord(
  text: string,
  line: number,
  { before, word, after }: WordInPdf,
): number | null {
  const wanted = word.normalize('NFKC');
  const wordsBefore = wordsOf(before).slice(-NEIGHBOURS).reverse();
  const wordsAfter = wordsOf(after).slice(0, NEIGHBOURS);

  const found: { word: string; position: number; line: number }[] = [];
  let start = 0;
  text.split('\n').forEach((content, index) => {
    if (Math.abs(index + 1 - line) <= LINES_AROUND) {
      for (const match of content.matchAll(/\\[a-zA-Z]+|[\p{L}\p{N}]+/gu)) {
        if (match[0].startsWith('\\')) continue; // a command, which the PDF does not show
        found.push({ word: match[0], position: start + match.index, line: index + 1 });
      }
    }
    start += content.length + 1;
  });

  let best: { position: number; score: number } | null = null;
  for (const [index, candidate] of found.entries()) {
    // Commands between the words shift them, so only count how many neighbours are near.
    const near = (words: string[], from: number, to: number) => {
      const around = new Set(found.slice(Math.max(from, 0), to).map((entry) => entry.word));
      return words.filter((neighbour) => around.has(neighbour)).length;
    };
    const score =
      near(wordsBefore, index - NEIGHBOURS - 2, index) +
      near(wordsAfter, index + 1, index + NEIGHBOURS + 3) +
      (found[index - 1]?.word === wordsBefore[0] ? 1 : 0) +
      (found[index + 1]?.word === wordsAfter[0] ? 1 : 0) +
      (candidate.word === wanted ? EXACT_WORD : 0) -
      Math.abs(candidate.line - line) / 2;
    if (score < ENOUGH) continue;
    if (!best || score > best.score) best = { position: candidate.position, score };
  }
  return best?.position ?? null;
}
