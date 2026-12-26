/**
 * Finds the places of the characters that LaTeX left out of the PDF.
 *
 * The log only names the character and the font. Often it does not even name the right file,
 * so the character is looked up in all files of the document. Every line gets one problem,
 * with a button that writes the command.
 */

import type { Diagnostic, QuickFix } from '../diagnostics/diagnostic.ts';
import type { LogEntry } from '../diagnostics/latexLog.ts';
import {
  findSpecialCharacters,
  isLost,
  readFonts,
  writeCharacters,
  type SpecialCharacter,
} from '../latex/characters.ts';
import { characterCode } from '../latex/characterTable.ts';
import type { ListedCode } from './listedCode.ts';
import type { TextChange } from '../latex/visualEdits.ts';

/** A file of the document. */
interface Source {
  file: string;
  text: string;
}

/** More lines with the same character than this would hide the other problems. */
const MAX_LINES = 10;
/** Nobody can see that these are missing. */
const INVISIBLE = new Set(['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff']);

/** Reads the character from a message of the log. Null if it is about something else. */
function missingCharacter({ message }: LogEntry): string | null {
  const match =
    /^Missing character: There is no (.+?)(?: \((?:U\+|")([\dA-F]+)\))? in font (.+)/.exec(message);
  // Plots can use "nullfont" for ordinary letters, which has nothing to do with the text.
  if (!match || match[3] === 'nullfont') return null;
  const char = match[2] ? String.fromCodePoint(parseInt(match[2], 16)) : match[1]!;
  return char > '\x7f' ? char : null;
}

/**
 * Explains the missing characters of a log.
 *
 * @param sources The main document first, then the files that it includes.
 * @param listedCode The files with program code that they print.
 * @returns The problems, and the messages of the log that they do not cover.
 */
export function explainMissingCharacters(
  entries: readonly LogEntry[],
  sources: readonly Source[],
  listedCode: readonly ListedCode[] = [],
): { diagnostics: Diagnostic[]; others: LogEntry[] } {
  const others: LogEntry[] = [];
  /** The first message about each character. There is one for every font that lacks it. */
  const logged = new Map<string, LogEntry>();
  for (const entry of entries) {
    const char = missingCharacter(entry);
    if (char === null) others.push(entry);
    // LaTeX puts this one in place of letters that are not UTF-8, which has its own problem.
    else if (char === '\ufffd' && listedCode.some(({ isUtf8 }) => !isUtf8)) continue;
    else if (!logged.has(char) && !INVISIBLE.has(char)) logged.set(char, entry);
  }

  const fonts = readFonts(sources[0]?.text ?? '');
  if (logged.size === 0 && fonts.text !== 'old') return { diagnostics: [], others };
  const files = sources.map((source) => ({
    ...source,
    characters: findSpecialCharacters(source.text).filter(({ place }) => place !== 'hidden'),
  }));

  const raws = new Map([...logged].map(([char, { raw }]) => [char, raw]));
  if (fonts.text === 'old') {
    // These fonts have something else for some characters, so LaTeX sees no problem.
    for (const { char, place } of files.flatMap(({ characters }) => characters)) {
      if (char < '\u0100' && place === 'text' && isLost(char, place, fonts) && !raws.has(char)) {
        raws.set(char, `The log does not mention ${char}.`);
      }
    }
  }

  const diagnostics: Diagnostic[] = [];
  for (const [char, raw] of raws) {
    const inCode = listedCode.filter(({ text }) => text.includes(char));
    for (const { file, line, path } of inCode) {
      diagnostics.push({
        kind: 'missing-character',
        severity: 'warning',
        raw,
        title: `The character \`${char}\` of \`${path}\` is missing in the PDF`,
        explanation:
          'The font for program code does not contain it, so LaTeX left it out. Write it in another way in the code, for example as a word.',
        file,
        line,
      });
    }
    const isThis = (character: SpecialCharacter) => character.char === char;
    const all = files.flatMap(({ characters }) => characters.filter(isThis));
    // A character can be missing in formulas and fine in the text. Without knowledge about it,
    // every place counts, and a listing only if there is no other place.
    const isWanted = [
      (one: SpecialCharacter) => isLost(char, one.place, fonts),
      ({ place }: SpecialCharacter) => place !== 'listing',
      () => true,
    ].find((rule) => all.some(rule));
    // The log does not tell the places apart. One in the text counts if its font lacks it.
    if (inCode.length > 0 && !all.some((one) => isLost(char, one.place, fonts))) continue;
    if (!isWanted) {
      const entry = logged.get(char);
      if (entry) others.push(entry);
      continue;
    }

    const found = files.flatMap((source) =>
      linesWith(source, (one) => isThis(one) && isWanted(one), fonts.hasSymbols),
    );
    const isOther = !logged.has(char);
    for (const place of found.slice(0, MAX_LINES)) {
      diagnostics.push({
        kind: 'missing-character',
        severity: 'warning',
        raw,
        title: isOther
          ? `The character \`${char}\` becomes another one in the PDF`
          : /\s/.test(char)
            ? 'A special space is missing in the PDF'
            : `The character \`${char}\` is missing in the PDF`,
        explanation: explanationOf(char, isOther, fonts.hasSymbols, found.length),
        ...place,
      });
    }
  }
  return { diagnostics, others };
}

function explanationOf(char: string, isOther: boolean, hasSymbols: boolean, lines: number): string {
  const { text, math, needsSymbols } = characterCode(char) ?? {};
  const code = text ?? (math && `$${math}$`);
  const parts = [
    isOther
      ? 'The font of this document has something else in its place.'
      : /\s/.test(char)
        ? 'It often comes with text that is copied from a web page. The font does not contain it.'
        : 'The font does not contain it, so LaTeX left it out.',
  ];
  if (code && needsSymbols && !hasSymbols) {
    parts.push(
      `Add \`\\usepackage{amssymb}\` on its own line, after \`\\documentclass\`, and write \`${code}\` instead.`,
    );
  } else if (code?.trim()) parts.push(`LaTeX prints it with \`${code}\`.`);
  else if (!code) parts.push('Write it in another way, or use a font that has it.');
  if (lines > MAX_LINES) {
    parts.push(`It is on ${lines} lines, and these are the first ${MAX_LINES}.`);
  }
  return parts.join(' ');
}

/** Lists the lines of a file with some characters, and the change that writes their commands. */
function linesWith(
  { file, text, characters }: Source & { characters: SpecialCharacter[] },
  isWanted: (character: SpecialCharacter) => boolean,
  hasSymbols: boolean,
): { file: string; line: number; fix?: QuickFix }[] {
  const lines = new Map<number, SpecialCharacter[]>();
  let line = 1;
  let at = 0;
  for (const character of characters.filter(isWanted)) {
    for (; at < character.from; at++) if (text[at] === '\n') line++;
    lines.set(line, [...(lines.get(line) ?? []), character]);
  }
  const canWrite = ({ char, place }: SpecialCharacter) => {
    const code = characterCode(char);
    if (!code || (code.needsSymbols && !hasSymbols)) return false;
    return place === 'text' || (place === 'math' && code.math !== undefined);
  };
  const changes = writeCharacters(text, (one) => isWanted(one) && canWrite(one));
  return [...lines].map(([number, found]) => {
    const start = text.lastIndexOf('\n', found[0]!.from - 1) + 1;
    const end = text.indexOf('\n', start);
    const to = end === -1 ? text.length : end;
    const here = changes.filter((change) => change.from >= start && change.to <= to);
    const fix = fixOf(text.slice(start, to), start, number, here);
    return { file, line: number, ...(fix && { fix }) };
  });
}

/** Joins the changes on one line to one fix. */
function fixOf(
  line: string,
  start: number,
  number: number,
  changes: readonly TextChange[],
): QuickFix | null {
  if (changes.length === 0) return null;
  const from = changes[0]!.from - start;
  const to = changes.at(-1)!.to - start;
  let replace = '';
  let at = from;
  for (const change of changes) {
    replace += line.slice(at, change.from - start) + change.insert;
    at = change.to - start;
  }
  // The fix finds the first place with its text, so a few characters before it may be needed.
  let first = from;
  while (line.indexOf(line.slice(first, to)) !== first) first--;
  const codes = [...new Set(changes.map(({ insert }) => insert.trim()))].filter(Boolean);
  const all = changes.length > 1 ? 'all on this line ' : '';
  const label = codes.length > 0 ? `Replace ${all}with ${codes.join(' and ')}` : 'Fix the space';
  return {
    label,
    line: number,
    find: line.slice(first, to),
    replace: line.slice(first, from) + replace,
  };
}
