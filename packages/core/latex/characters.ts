/**
 * Keeps characters such as ≤ and σ from getting lost.
 *
 * LaTeX leaves out a character that its font does not have, and only a line in the log says
 * so. This file finds such characters in a document and writes the command for them: "$\leq$"
 * in a sentence, "\leq" in a formula. Code that is not printed as text, such as a file name, a
 * label, a comment or a listing, is never changed.
 */

import { listingOptions } from './listing.ts';
import {
  characterCode,
  isPrintedByDefault,
  isPrintedByOldFont,
  KNOWN_CHARACTERS,
  scriptOf,
} from './characterTable.ts';
import { DEFINITIONS, findCommands, groupEnd, preambleOf } from './commands.ts';
import { loadPackage } from './insertFloat.ts';
import type { Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/**
 * How LaTeX reads a place: as text, as a formula, as a name or a definition ("raw"), as a
 * listing, or not at all ("hidden").
 */
export type Place = 'text' | 'math' | 'raw' | 'listing' | 'hidden';

/** One character that is not on every keyboard, and how LaTeX reads it. */
export interface SpecialCharacter extends Range {
  char: string;
  place: Place;
}

/** What the settings of a document say about the characters that it can print. */
export interface DocumentFonts {
  /**
   * The font of the text: LaTeX's own one, one that the user has chosen, or an old one with
   * at most 256 characters.
   */
  text: 'default' | 'own' | 'old';
  /** True if formulas have a font with all signs. */
  hasMathFont: boolean;
  /** Characters that the document itself gives a meaning. */
  defined: string;
  /** True if commands such as \mathbb work. */
  hasSymbols: boolean;
}

/** The fonts of a document without any settings for them. */
export const DEFAULT_FONTS: DocumentFonts = {
  text: 'default',
  hasMathFont: false,
  defined: '',
  hasSymbols: false,
};

/** Packages that bring a font for formulas with all signs. */
const MATH_FONT = /^(?:unicode-math|fontsetup|libertinus|[a-z]+-otf)$/;
/** Packages that bring a text font with most signs. */
const TEXT_FONT = /^(?:libertine|libertinus)$/;
/** Packages that switch to the old fonts. */
const OLD_FONT = /^(?:fourier|stix2?)$/;
const SYMBOLS =
  /^(?:amssymb|unicode-math|fontsetup|libertinus|newtxmath|stix2?|kpfonts|[a-z]+-otf)$/;

/**
 * Reads from the settings which characters a document can print.
 *
 * @param text The main document. An included file has no settings of its own.
 */
export function readFonts(text: string): DocumentFonts {
  const range = preambleOf(text) ?? { from: 0, to: text.length };
  const fonts = { ...DEFAULT_FONTS };
  const commands = findCommands(
    text,
    /^(?:usepackage|RequirePackage|set(?:main|roman)font|newunicodechar|DeclareUnicodeCharacter)$/,
    range,
  );
  for (const { name, args, optional } of commands) {
    const value = args[0] ? text.slice(args[0].from, args[0].to).trim() : '';
    if (name === 'newunicodechar') fonts.defined += value;
    else if (name === 'DeclareUnicodeCharacter') {
      if (/^[\da-f]{1,5}$/i.test(value)) fonts.defined += String.fromCodePoint(parseInt(value, 16));
    } else if (name.startsWith('set')) fonts.text = 'own';
    else {
      for (const loaded of value.split(',').map((item) => item.trim())) {
        if (loaded === 'fontenc' && fonts.text !== 'own') {
          // The last encoding in the list is the one that is used.
          const used = optional && text.slice(optional.from, optional.to).split(',').at(-1)!.trim();
          fonts.text = used && used !== 'TU' ? 'old' : 'default';
        }
        if (OLD_FONT.test(loaded) && fonts.text !== 'own') fonts.text = 'old';
        if (TEXT_FONT.test(loaded)) fonts.text = 'own';
        if (MATH_FONT.test(loaded)) fonts.hasMathFont = true;
        if (SYMBOLS.test(loaded)) fonts.hasSymbols = true;
      }
    }
  }
  return fonts;
}

/** True if the PDF would not show a character of the table at this kind of place. */
export function isLost(char: string, place: Place, fonts: DocumentFonts): boolean {
  if (!characterCode(char) || fonts.defined.includes(char)) return false;
  if (place === 'math') return !fonts.hasMathFont && characterCode(char)?.math !== undefined;
  if (place !== 'text' || fonts.text === 'own') return false;
  return fonts.text === 'old' ? !isPrintedByOldFont(char) : !isPrintedByDefault(char);
}

/** Environments that LaTeX prints as they are. */
const LISTING = /^(?:verbatim|Verbatim|lstlisting|minted)\*?$/;
/** Environments that LaTeX does not print at this place. */
const HIDDEN = /^(?:comment|filecontents)\*?$/;
const MATH =
  /^(?:math|displaymath|equation|align|gather|multline|eqnarray|flalign|alignat|dmath|IEEEeqnarray)\*?$/;
/** Commands whose arguments are names, places, sizes or units instead of text. */
const RAW =
  /^(?:label|[a-zA-Z]*ref|[a-zA-Z]*cite[a-zA-Z]*|url|path|nolinkurl|includegraphics|graphicspath|input|include|subfile|includeonly|includepdf|verbatiminput|VerbatimInput|inputminted|lstset|lstdefinestyle|lstdefinelanguage|bibliography|bibliographystyle|addbibresource|usepackage|RequirePackage|documentclass|pagestyle|thispagestyle|pagenumbering|geometry|hypersetup|pgfplotsset|usetikzlibrary|definecolor|color|hspace|vspace|setlength|setcounter|addtocounter|set(?:main|roman|sans|mono|math)font|fontspec|newfontfamily|newunicodechar|DeclareUnicodeCharacter|DeclareMathOperator|SI|si|qty|unit|num|ang|SIrange|qtyrange|ce)\*?$/;
/** Commands with a name first and text after it. */
const RAW_FIRST = /^(?:href|textcolor|colorbox|hyperlink|hypertarget|onlyin|ifversion)$/;
/** Commands that print text inside a formula. */
const TEXT_IN_MATH =
  /^(?:text(?:rm|bf|it|sf|tt|normal|md|up|sl|sc)?|mbox|hbox|fbox|intertext|shortintertext|tag|footnote|parbox|caption)\*?$/;

/** A part of the text that ends with a certain mark. */
interface Level {
  close: '}' | '$' | '$$' | '\\)' | '\\]' | 'end';
  place: Place;
}

/** Finds all characters outside ASCII, in the order of the text. */
export function findSpecialCharacters(text: string): SpecialCharacter[] {
  const found: SpecialCharacter[] = [];
  const special = /[\\%${}\n]|[^\0-\x7f]/gu;
  const levels: Level[] = [];
  /** How the next group is read, if a command before it says so. */
  let nextGroup: Place | null = null;
  const place = () => levels.at(-1)?.place ?? 'text';

  /** Adds everything in a part of which the reading is known. Returns its end. */
  const take = (from: number, to: number, kind: Place): number => {
    for (const { 0: char, index } of text.slice(from, to).matchAll(/[^\0-\x7f]/gu)) {
      found.push({ from: from + index, to: from + index + char.length, char, place: kind });
    }
    return to;
  };
  /** Leaves a level and everything that was left open in it. */
  const leave = (close: Level['close']): boolean => {
    const index = levels.findLastIndex((level) => level.close === close);
    if (index === -1) return false;
    levels.length = index;
    return true;
  };
  const lineEnd = (from: number) => {
    const end = text.indexOf('\n', from);
    return end === -1 ? text.length : end;
  };
  /**
   * Finds the end of the arguments of a command: the options before its groups in braces, and
   * at most `count` of these groups.
   */
  const argumentsEnd = (from: number, count = Infinity): number => {
    let at = from;
    let groups = 0;
    while (groups === 0 || groups < count) {
      // Only the first one may have a space before it. "\ref{a} [b]" has text in brackets.
      const open = (at === from ? /^[ \t]*([[{])/ : /^([[{])/).exec(text.slice(at, at + 20));
      const isGroup = open?.[1] === '{';
      if (!open || (isGroup && groups === count)) break;
      const end = groupEnd(text, at + open[0].length, isGroup ? '}' : ']');
      if (end === null) break;
      at = end + 1;
      if (isGroup) groups++;
    }
    return at;
  };

  for (let match = special.exec(text); match; match = special.exec(text)) {
    const char = match[0];
    const at = match.index;
    if (char === '{') {
      levels.push({ close: '}', place: nextGroup ?? place() });
    } else if (char === '}') leave('}');
    else if (char === '%') special.lastIndex = take(at, lineEnd(at), 'hidden');
    else if (char === '\n') {
      // LaTeX does not allow a formula to go on after an empty line, so its end is missing.
      if (/^[ \t]*\n/.test(text.slice(at + 1, at + 200))) {
        const open = levels.findIndex(({ close }) => close === '$' || close === '$$');
        if (open !== -1) levels.length = open;
      }
      continue;
    } else if (char === '$') {
      if (place() === 'text') {
        const close = text[at + 1] === '$' ? '$$' : '$';
        levels.push({ close, place: 'math' });
        special.lastIndex = at + close.length;
      } else {
        // Groups can be open in the formula, but text in it has formulas of its own.
        const open = levels.findLast(({ close }) => close === '$' || close === '$$');
        if (open) leave(open.close);
        if (open?.close === '$$' && text[at + 1] === '$') special.lastIndex = at + 2;
      }
    } else if (char !== '\\') {
      found.push({ from: at, to: at + char.length, char, place: place() });
    } else {
      const name = /^[a-zA-Z@]+\*?/.exec(text.slice(at + 1, at + 60))?.[0];
      if (!name) {
        const next = text[at + 1];
        if (next === '(' || next === '[') {
          levels.push({ close: next === '(' ? '\\)' : '\\]', place: 'math' });
        } else if (next === ')' || next === ']') leave(`\\${next}`);
        // The character after the backslash can itself be a special one.
        special.lastIndex = at + (next !== undefined && next > '\x7f' ? 1 : 2);
        nextGroup = null;
        continue;
      }
      const end = at + 1 + name.length;
      special.lastIndex = end;
      nextGroup = null;
      if (name === 'begin') {
        const environment = /^\s*\{([^{}\n]*)\}/.exec(text.slice(end, end + 100));
        if (!environment) continue;
        const [code, plain = ''] = environment;
        const inner = end + code.length;
        if (LISTING.test(plain) || HIDDEN.test(plain)) {
          const close = text.indexOf(`\\end{${plain}}`, inner);
          const kind = HIDDEN.test(plain) ? 'hidden' : 'listing';
          special.lastIndex = take(inner, close === -1 ? text.length : close, kind);
          continue;
        }
        levels.push({ close: 'end', place: MATH.test(plain) ? 'math' : place() });
        special.lastIndex = inner;
      } else if (name === 'end') {
        const environment = /^\s*\{([^{}\n]*)\}/.exec(text.slice(end, end + 100));
        leave('end');
        if (!environment) continue;
        special.lastIndex = end + environment[0].length;
        if (environment[1] === 'document') {
          special.lastIndex = take(special.lastIndex, text.length, 'hidden');
        }
      } else if (/^(?:verb\*?|lstinline|mintinline)$/.test(name)) {
        const start = name.startsWith('verb')
          ? end
          : argumentsEnd(end, name === 'mintinline' ? 1 : 0);
        const open = text[start] ?? '\n';
        const close = text.indexOf(open === '{' ? '}' : open, start + 1);
        if (close !== -1 && close <= lineEnd(start)) {
          special.lastIndex = take(start, close + 1, 'listing');
        }
      } else if (DEFINITIONS.test(name)) {
        // The new command can be meant for text and for formulas.
        const bare = /^\s*\\[a-zA-Z@]+[#\d]*/.exec(text.slice(end, end + 80))?.[0].length ?? 0;
        special.lastIndex = take(end, argumentsEnd(end + bare), 'raw');
      } else if (name === 'hyperref') special.lastIndex = take(end, argumentsEnd(end, 0), 'raw');
      // Before the names, because \href ends like \ref.
      else if (RAW_FIRST.test(name)) special.lastIndex = take(end, argumentsEnd(end, 1), 'raw');
      else if (name === 'lstinputlisting') {
        // Only the caption is text; the rest are names and settings.
        const to = argumentsEnd(end);
        const open = text.indexOf('[', end);
        const close = open !== -1 && open < to ? groupEnd(text, open + 1, ']') : null;
        const caption =
          close !== null &&
          listingOptions(text, { from: open + 1, to: close }).find(({ key }) => key === 'caption');
        if (caption) {
          const { from: start, to: stop } = caption.inner;
          take(end, start, 'raw');
          for (const one of findSpecialCharacters(text.slice(start, stop))) {
            found.push({ ...one, from: one.from + start, to: one.to + start });
          }
          special.lastIndex = take(stop, to, 'raw');
        } else special.lastIndex = take(end, to, 'raw');
      } else if (RAW.test(name)) special.lastIndex = take(end, argumentsEnd(end), 'raw');
      else if (TEXT_IN_MATH.test(name)) nextGroup = 'text';
      else if (name === 'ensuremath') nextGroup = 'math';
      continue;
    }
    nextGroup = null;
  }
  return found;
}

/** The code for characters that follow each other directly, all in text or all in a formula. */
function writeRun(run: readonly SpecialCharacter[]): { code: string; isFormula: boolean } {
  const isMath = run[0]!.place === 'math';
  const code = characterCode(run[0]!.char)!;
  if (!isMath && code.text !== undefined) return { code: code.text, isFormula: false };
  let formula = '';
  for (let index = 0; index < run.length; index++) {
    const script = scriptOf(run[index]!.char);
    let part = characterCode(run[index]!.char)!.math ?? '';
    if (script) {
      // LaTeX allows one exponent, so the digits of ¹² belong together.
      let digits = script.digit;
      for (; index + 1 < run.length; index++) {
        const next = scriptOf(run[index + 1]!.char);
        if (next?.sign !== script.sign) break;
        digits += next.digit;
      }
      part = script.sign + (digits.length > 1 ? `{${digits}}` : digits);
    }
    formula = joinCode(formula, part);
  }
  return { code: formula, isFormula: !isMath };
}

const EXPONENT = /\^(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\\{}\s])$/;
const INDEX = /_(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\\{}\s])$/;

/** Joins parts of a formula. A command must not swallow the letter after it. */
function joinCode(before: string, after: string): string {
  if (/\\[a-zA-Z]+$/.test(before) && /^[a-zA-Z]/.test(after)) return `${before} ${after}`;
  // A second exponent needs something empty to stand on.
  const isSecond =
    (/^[\^']/.test(after) && EXPONENT.test(before)) || (/^_/.test(after) && INDEX.test(before));
  return isSecond ? `${before}{}${after}` : before + after;
}

/**
 * Writes the commands for some characters of a text.
 *
 * @param isWanted Decides about each character. It must have a code for its place.
 * @param canChange Limits the characters that are changed because of a wanted one beside them.
 * @returns One change for each character or group of them, sorted.
 */
export function writeCharacters(
  text: string,
  isWanted: (character: SpecialCharacter) => boolean,
  canChange: (character: SpecialCharacter) => boolean = () => true,
): TextChange[] {
  const characters = findSpecialCharacters(text);
  const wanted = new Set(characters.filter(isWanted));
  // A raised 2 that is printed must look like the raised minus before it that is not.
  const scripts = characters.map(({ char }) => scriptOf(char)?.sign);
  const isNeighbour = (left: number, right: number) =>
    scripts[left] !== undefined &&
    scripts[left] === scripts[right] &&
    characters[left]!.to === characters[right]!.from &&
    canChange(characters[left]!) &&
    canChange(characters[right]!);
  for (let index = 1; index < characters.length; index++) {
    if (isNeighbour(index - 1, index) && wanted.has(characters[index - 1]!)) {
      wanted.add(characters[index]!);
    }
  }
  for (let index = characters.length - 1; index > 0; index--) {
    if (isNeighbour(index - 1, index) && wanted.has(characters[index]!)) {
      wanted.add(characters[index - 1]!);
    }
  }

  const changes: TextChange[] = [];
  const list = characters.filter((character) => wanted.has(character));
  for (let index = 0; index < list.length;) {
    const run = [list[index]!];
    const isText = (character: SpecialCharacter) =>
      character.place === 'text' && characterCode(character.char)?.text !== undefined;
    while (!isText(run[0]!)) {
      const next = list[index + run.length];
      if (next?.from !== run.at(-1)!.to || next.place !== run[0]!.place || isText(next)) break;
      run.push(next);
    }
    index += run.length;
    const { from } = run[0]!;
    const { to } = run.at(-1)!;
    const { code, isFormula } = writeRun(run);
    if (isFormula) {
      changes.push({ from, to, insert: `$${code}$` });
      continue;
    }
    const last = changes.at(-1);
    const start = last?.to === from ? last.insert : text.slice(Math.max(0, from - 80), from);
    let insert = joinCode(start, code).slice(start.length);
    const isNextChanged = list[index]?.from === to;
    if (!isNextChanged && /\\[a-zA-Z]+$/.test(insert) && /^[a-zA-Z]/.test(text.slice(to, to + 1)))
      insert += ' ';
    changes.push({ from, to, insert });
  }
  return changes;
}

/** Applies sorted changes to a text. */
function applyChanges(text: string, changes: readonly TextChange[]): string {
  let result = '';
  let at = 0;
  for (const { from, to, insert } of changes) {
    result += text.slice(at, from) + insert;
    at = to;
  }
  return result + text.slice(at);
}

/** Writes LaTeX code that is complete on its own, such as a cell of a table. */
export function keepInCode(code: string, fonts: DocumentFonts): string {
  if (!/[^\0-\x7f]/.test(code)) return code;
  return applyChanges(
    code,
    writeCharacters(
      code,
      ({ char, place }) =>
        isLost(char, place, fonts) && (fonts.hasSymbols || !characterCode(char)?.needsSymbols),
    ),
  );
}

/** The same for a formula without the marks around it. */
export function keepInFormula(formula: string, fonts: DocumentFonts): string {
  // The marks tell keepInCode where it is, and go away again.
  return keepInCode(`\\(${formula}\\)`, fonts).slice(2, -2);
}

/**
 * Changes an edit so that no character that it adds gets lost.
 *
 * Only new text is changed, never what was in the document before. For signs such as ℝ it also
 * loads the package amssymb, if the settings are in the same file.
 *
 * @param text The text before the edit.
 */
export function keepCharacters(text: string, edit: TextEdit, fonts: DocumentFonts): TextEdit {
  if (!edit.changes.some(({ insert }) => /[^\0-\x7f]/.test(insert))) return edit;
  const after = applyChanges(text, edit.changes);
  let shift = 0;
  const added = edit.changes.map(({ from, to, insert }) => {
    const start = from + shift;
    shift += insert.length - (to - from);
    return { from: start, to: start + insert.length };
  });
  const isAdded = ({ from, to }: Range) =>
    added.some((range) => range.from <= from && to <= range.to);
  const settings = preambleOf(text);
  const load = settings && loadPackage(text.slice(0, settings.to), 'amssymb');
  const canLoad = load !== null && edit.changes.every(({ from }) => from >= load.to);
  let needsSymbols = false;
  const written = writeCharacters(
    after,
    (character) => {
      if (!isAdded(character) || !isLost(character.char, character.place, fonts)) return false;
      if (fonts.hasSymbols || !characterCode(character.char)?.needsSymbols) return true;
      needsSymbols ||= canLoad;
      return canLoad;
    },
    isAdded,
  );
  if (written.length === 0) return edit;

  const changes = edit.changes.map((change, index) => {
    const range = added[index]!;
    const inside = written
      .filter(({ from, to }) => range.from <= from && to <= range.to)
      .map(({ from, to, insert }) => ({ from: from - range.from, to: to - range.from, insert }));
    return { ...change, insert: applyChanges(change.insert, inside) };
  });
  let { cursor } = edit;
  if (cursor !== undefined) {
    const old = cursor;
    for (const { from, to, insert } of written) {
      if (to <= old) cursor += insert.length - (to - from);
    }
  }
  if (load && needsSymbols) {
    changes.unshift(load);
    if (cursor !== undefined) cursor += load.insert.length;
  }
  return { changes, ...(cursor !== undefined && { cursor }) };
}

/** The characters of the table, by the formula that stands for them in a sentence. */
const BY_FORMULA = new Map(
  KNOWN_CHARACTERS.flatMap((char): [string, string][] => {
    const { code, isFormula } = writeRun([{ char, place: 'text', from: 0, to: char.length }]);
    return isFormula ? [[code, char]] : [];
    // The first of two characters with the same command wins.
  }).reverse(),
);

/**
 * Turns formulas that only stand for a character back into it, for a place where people edit
 * plain text. Only formulas that {@link keepInCode} would write in the same way are changed.
 */
export function readCharacters(code: string, fonts: DocumentFonts): string {
  return code.replace(/\$([^$]+)\$/g, (formula, body: string) => {
    const char = BY_FORMULA.get(body);
    return char !== undefined && keepInCode(char, fonts) === formula ? char : formula;
  });
}
