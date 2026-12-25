/**
 * The text of a PDF page: finding words in it, and what a selection puts on the clipboard.
 *
 * A PDF has no words or paragraphs, only pieces of text with a place. pdf.js gives them in
 * reading order and says after which piece a line ends. A word can be spread over pieces and lines.
 */

/** One piece of text on a page. */
export interface TextPiece {
  text: string;
  /** True if the line ends after this piece. */
  endsLine: boolean;
}

/** A page, prepared for searching. */
export interface PageText {
  /** The text in small letters, with accents as signs of their own and one space between words. */
  text: string;
  /** For every character of `text`: its piece, and the characters of that piece it comes from. */
  pieces: Int32Array;
  from: Int32Array;
  to: Int32Array;
}

/** A place in the `text` of a page. */
export interface TextMatch {
  start: number;
  /** One after the last character. */
  end: number;
}

/** Characters inside one piece. */
export interface PieceRange {
  piece: number;
  from: number;
  to: number;
}

/** A place between two characters of a page. */
export interface PiecePoint {
  piece: number;
  offset: number;
}

/**
 * Stands for a hyphen at the end of a line. Nobody can tell whether LaTeX put it there or whether
 * it belongs to the word, so a search finds the word with and without it.
 */
const LINE_HYPHEN = '\u0001';

/** Signs that nobody types, and the ones on the keyboard that find them. */
const KEYBOARD: Record<string, string> = {
  '\u00ad': LINE_HYPHEN,
  '\0': '',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '‐': '-',
  '‑': '-',
  '–': '-',
  '—': '-',
  '−': '-',
  ß: 'ss',
  ẞ: 'ss',
};

/** Rewrites one character for searching. The result can be longer: "ﬁ" becomes "fi". */
const fold = (char: string) =>
  KEYBOARD[char] ?? char.normalize('NFKD').toLowerCase().replace(/\s/g, ' ');

/** Prepares the pieces of a page for searching. */
export function readPageText(pieces: readonly TextPiece[]): PageText {
  const text: string[] = [];
  const places: [number[], number[], number[]] = [[], [], []];
  const add = (sign: string, piece: number, from: number, to: number) => {
    text.push(sign);
    places[0].push(piece);
    places[1].push(from);
    places[2].push(to);
  };

  /** The space or line end before the next character, if there is one. */
  let gap: { piece: number; from: number; to: number; endsLine: boolean } | null = null;
  let lastChar = '';
  pieces.forEach((piece, index) => {
    let offset = 0;
    for (const char of piece.text) {
      const [from, to] = [offset, offset + char.length];
      offset = to;
      for (const sign of fold(char)) {
        if (sign === ' ') {
          gap ??= { piece: index, from, to, endsLine: false };
          continue;
        }
        if (gap) {
          const splitsWord =
            gap.endsLine &&
            /[-‐]/.test(lastChar) &&
            /[\p{L}\p{N}\p{M}]/u.test(text.at(-2) ?? '') &&
            /[\p{L}\p{N}]/u.test(sign);
          if (splitsWord) text[text.length - 1] = LINE_HYPHEN;
          else if (text.length > 0 && text.at(-1) !== LINE_HYPHEN) {
            add(' ', gap.piece, gap.from, gap.to);
          }
          gap = null;
        }
        add(sign, index, from, to);
        lastChar = char;
      }
    }
    if (piece.endsLine) {
      gap ??= { piece: index, from: offset, to: offset, endsLine: true };
      gap.endsLine = true;
    }
  });
  const [inPieces, from, to] = places;
  // Signs outside the basic plane are two units long in a string, so count them like that.
  const units = text.flatMap((sign, index) => Array<number>(sign.length).fill(index));
  return {
    text: text.join(''),
    pieces: Int32Array.from(units, (index) => inPieces[index]!),
    from: Int32Array.from(units, (index) => from[index]!),
    to: Int32Array.from(units, (index) => to[index]!),
  };
}

/** Writes a character as it must stand in a regular expression. */
const escaped = (char: string) => `\\u{${char.codePointAt(0)!.toString(16)}}`;

/**
 * Turns what the user types into a regular expression for `PageText.text`, or null if there is
 * nothing to look for. A letter without an accent also finds the ones with an accent, but not the
 * other way round: who types an accent means it.
 */
function patternOf(query: string): RegExp | null {
  const wanted = [...query].map(fold).join('').replaceAll(LINE_HYPHEN, '');
  const clusters = wanted
    .replace(/ +/g, ' ')
    .trim()
    .matchAll(/(\P{M})(\p{M}*)/gu);
  const parts = Array.from(clusters, ([, base = '', accents = '']) => {
    const sign = base === '-' ? `[-${escaped(LINE_HYPHEN)}]` : escaped(base);
    return sign + (accents ? `${[...accents].map(escaped).join('')}(?!\\p{M})` : '\\p{M}*');
  });
  return parts.length > 0 ? new RegExp(parts.join(`${escaped(LINE_HYPHEN)}?`), 'gu') : null;
}

/** Finds all places with these words on a page. */
export function findOnPage(page: PageText, query: string): TextMatch[] {
  const pattern = patternOf(query);
  if (!pattern) return [];
  return Array.from(page.text.matchAll(pattern), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Returns which characters of which pieces a match consists of, to mark them. */
export function rangesOfMatch(page: PageText, { start, end }: TextMatch): PieceRange[] {
  const ranges: PieceRange[] = [];
  for (let index = start; index < end; index++) {
    const [piece, from, to] = [page.pieces[index]!, page.from[index]!, page.to[index]!];
    const last = ranges.at(-1);
    if (last?.piece === piece) last.to = Math.max(last.to, to);
    else ranges.push({ piece, from, to });
  }
  return ranges.filter(({ from, to }) => to > from);
}

/**
 * Returns the text of a selection on one page, for the clipboard.
 *
 * Every line of the PDF stays a line, because in a table, a list or code the lines matter. Hyphens
 * at the end of a line stay too, because they can belong to the word.
 *
 * @param from The start of the selection; the start of the page if it is left out.
 * @param to Its end; the end of the page if it is left out.
 */
export function copiedText(
  pieces: readonly TextPiece[],
  from: PiecePoint = { piece: 0, offset: 0 },
  to: PiecePoint = { piece: pieces.length - 1, offset: Infinity },
): string {
  const text = pieces
    .slice(from.piece, to.piece + 1)
    .map((piece, index) => {
      const number = from.piece + index;
      const start = number === from.piece ? from.offset : 0;
      const end = number === to.piece ? to.offset : Infinity;
      return piece.text.slice(start, end) + (piece.endsLine && number < to.piece ? '\n' : '');
    })
    .join('');
  return (
    text
      // Joined letters such as "ﬁ" are one character in the PDF, which other programs cannot search.
      .replace(/[\ufb00-\ufb06]/g, (sign) => sign.normalize('NFKC'))
      .replaceAll('\0', '')
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
  );
}
