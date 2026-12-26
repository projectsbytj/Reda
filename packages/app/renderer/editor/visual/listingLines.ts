/** Which lines of a file a card shows: as text, and as the user types them. */

import type { LineRange } from '@reda/core/browser';

/** Says how much of the file the PDF shows, such as "Lines 3–9 of 40". */
export function describeLines(lines: LineRange | null, lineCount: number): string {
  if (lineCount === 0) return 'Empty file';
  if (!lines) return lineCount === 1 ? '1 line' : `${lineCount} lines`;
  const last = Math.min(lines.last ?? lineCount, lineCount);
  if (lines.first > last) return `No line from ${lines.first} on, of ${lineCount}`;
  return lines.first === last
    ? `Line ${last} of ${lineCount}`
    : `Lines ${lines.first}–${last} of ${lineCount}`;
}

/**
 * Reads the two fields for the lines.
 *
 * @param lineCount How many lines the file has; null if it is not known.
 * @returns Null for all lines, and undefined if a field has no number.
 */
export function readLines(
  from: string,
  to: string,
  lineCount: number | null,
): LineRange | null | undefined {
  const numbers = [from, to].map((field) => (/^\s*\d*\s*$/.test(field) ? Number(field) : NaN));
  if (numbers.some(Number.isNaN)) return undefined;
  const end = lineCount || Infinity;
  // An empty field stands for the start or the end of the file.
  let first = Math.min(numbers[0] || 1, end);
  let last = Math.min(numbers[1] || end, end);
  if (first > last) [first, last] = [last, first];
  if (last === end) return first === 1 ? null : { first, last: null };
  return { first, last };
}
