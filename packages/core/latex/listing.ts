/**
 * Reads \lstinputlisting, the command that prints a file with program code.
 *
 * The visual view shows it as a card with the first lines of the file. Only commands whose card
 * looks like the PDF are read; every other one stays a block of code, as with figures.
 */

import { groupEnd } from './commands.ts';
import type { Range } from './scanLatex.ts';

/** One option such as language=Python, without the spaces and commas around it. */
export interface ListingOption extends Range {
  key: string;
  /** Without the braces around it. */
  value: string;
  /** Where the value is, without its braces. An option without "=" has an empty one. */
  inner: Range;
  isBraced: boolean;
}

/** A listing of a file. */
export interface ListingNode extends Range {
  kind: 'listing';
  /** The options in [...], without the brackets. Null if there are none. */
  optionList: Range | null;
  options: ListingOption[];
  /** Where the options would go if there are none: after \lstinputlisting. */
  optionsAt: number;
  /** The name of the file, without the braces. */
  path: Range;
  /** The caption, which is the only part that stays text in the visual view. */
  caption: Range | null;
  /** Without braces, a comma would end the caption, so they are added at the first edit. */
  isCaptionBraced: boolean;
  /** True if this command puts the caption below the code. */
  isBelow: boolean;
}

/** Options that change nothing which the card shows. Any other makes the listing a block of code. */
const HARMLESS = new RegExp(
  `^(?:${[
    'language|alsolanguage|caption|label|firstline|lastline|firstnumber|captionpos|float|floatplacement|nolol',
    '(?:basic|keyword|ndkeyword|comment|string|identifier|directive|number|emph|texcs)?style',
    '(?:more|delete|other)?(?:keywords|ndkeywords|emph|comment|string|directives|texcs)',
    'alsoletter|alsodigit|alsoother|sensitive|upquote|literate|inputencoding|extendedchars',
    'numbers|stepnumber|numbersep|numberblanklines|numberfirstline',
    'frame|framerule|framesep|frameround|framexleftmargin|framexrightmargin|framextopmargin|framexbottommargin',
    'rulesep|rulecolor|rulesepcolor|fillcolor|backgroundcolor',
    'breaklines|breakatwhitespace|breakindent|breakautoindent|prebreak|postbreak',
    'tabsize|showspaces|showtabs|showstringspaces|showlines|tab|columns|flexiblecolumns|basewidth|fontadjust|keepspaces',
    'aboveskip|belowskip|abovecaptionskip|belowcaptionskip|lineskip|linewidth|xleftmargin|xrightmargin|resetmargins',
  ].join('|')})$`,
);

/** Code that LaTeX does not allow in a caption, or that needs more than one line. */
const NOT_IN_CAPTION =
  /\n[ \t]*\n|\\(?:begin|end|item|par|includegraphics|caption|lstinputlisting)\b|\\\[|\$\$/;

/** The end of the line around a position, before its line break. */
function lineEnd(text: string, position: number): number {
  const end = text.indexOf('\n', position);
  return end === -1 ? text.length : end;
}

/**
 * Finds a "]" that is in no braces.
 *
 * The package takes everything before one for a short caption, wherever it is, and prints the
 * parts of the caption in the wrong order.
 */
function looseBracket(code: string): number {
  let braces = 0;
  for (let at = 0; at < code.length; at++) {
    if (code[at] === '\\') at++;
    else if (code[at] === '{') braces++;
    else if (code[at] === '}') braces--;
    else if (code[at] === ']' && braces === 0) return at;
  }
  return -1;
}

/** Puts braces around brackets that would end the options, or be taken for a short caption. */
export function protectBrackets(code: string): string {
  if (looseBracket(code) === -1) return code.startsWith('[') ? `{[}${code.slice(1)}` : code;
  // The option of a command stays as it is; the braces go around the whole command.
  return code.replace(
    /\\[a-zA-Z]+\*?(?:\[[^\]{}]*\])+(?:\{(?:[^{}]|\{[^{}]*\})*\})*|\\.|\{[[\]]\}|[[\]]/g,
    (found) => (found.length > 1 && !found.includes('[') ? found : wrap(found)),
  );
}

const wrap = (found: string) => (/^\{[[\]]\}$/.test(found) ? found : `{${found}}`);

/** Splits the options at the commas that are in no braces. */
export function listingOptions(text: string, list: Range | null): ListingOption[] {
  const options: ListingOption[] = [];
  if (!list) return options;
  let start = list.from;
  while (start <= list.to) {
    let end = start;
    while (end < list.to && text[end] !== ',') {
      if (text[end] === '{') end = Math.min(groupEnd(text, end + 1) ?? list.to, list.to);
      else if (text[end] === '\\') end++;
      end++;
    }
    end = Math.min(end, list.to);
    const option = readOption(text, start, end);
    if (option) options.push(option);
    start = end + 1;
  }
  return options;
}

/** Reads one option between two commas. Null if there is nothing. */
function readOption(text: string, start: number, end: number): ListingOption | null {
  const code = text.slice(start, end);
  if (!code.trim()) return null;
  const from = start + code.length - code.trimStart().length;
  const to = start + code.trimEnd().length;
  const [, key = '', before = ''] = /^([^=]*?)(\s*=\s*|$)/.exec(text.slice(from, to))!;
  const inner = { from: from + key.length + before.length, to };
  const isBraced = text[inner.from] === '{' && groupEnd(text, inner.from + 1) === to - 1;
  if (isBraced) {
    inner.from++;
    inner.to--;
  }
  return { from, to, key, value: text.slice(inner.from, inner.to), inner, isBraced };
}

/**
 * Reads a listing that starts at a position.
 *
 * @param limit The end of the part of the document that is being read.
 * @returns Null if the visual view could not show it as it is in the PDF.
 */
export function readListing(text: string, from: number, limit: number): ListingNode | null {
  const name = '\\lstinputlisting';
  if (!text.startsWith(name, from)) return null;
  // The card takes complete lines, so nothing else may be on them.
  if (text.slice(text.lastIndexOf('\n', from - 1) + 1, from).trim()) return null;
  const optionsAt = from + name.length;
  const skipSpace = (at: number) =>
    at + /^[ \t]*\n?[ \t]*/.exec(text.slice(at, at + 200))![0].length;

  let at = skipSpace(optionsAt);
  let optionList: Range | null = null;
  if (text[at] === '[') {
    const end = groupEnd(text, at + 1, ']', limit);
    if (end === null) return null;
    optionList = { from: at + 1, to: end };
    at = skipSpace(end + 1);
  }
  const pathEnd = text[at] === '{' ? groupEnd(text, at + 1, '}', limit) : null;
  if (pathEnd === null) return null;
  const path = { from: at + 1, to: pathEnd };
  const to = pathEnd + 1;
  if (text.slice(to, lineEnd(text, to)).trim()) return null;
  // A name with a command in it is only known to LaTeX.
  const file = text.slice(path.from, path.to);
  if (!file.trim() || /[\\{}%#~\n]/.test(file)) return null;
  // A comment could hide a bracket or a comma.
  if (optionList && /(?<!\\)%/.test(text.slice(optionList.from, optionList.to))) return null;

  const options = listingOptions(text, optionList);
  if (!options.every(isHarmless)) return null;
  if (new Set(options.map(({ key }) => key)).size < options.length) return null;
  const caption = options.find(({ key }) => key === 'caption');
  if (caption && (NOT_IN_CAPTION.test(caption.value) || looseBracket(caption.value) !== -1))
    return null;
  return {
    kind: 'listing',
    from,
    to,
    optionList,
    options,
    optionsAt,
    path,
    caption: caption ? { ...caption.inner } : null,
    isCaptionBraced: caption?.isBraced ?? false,
    isBelow: options.some(({ key, value }) => key === 'captionpos' && value.trim() === 'b'),
  };
}

/** True if the card can show a listing with this option. */
function isHarmless({ key, value }: ListingOption): boolean {
  if (key === 'firstline' || key === 'lastline') return /^\s*\d+\s*$/.test(value);
  // "last" goes on after another listing, which only LaTeX can count.
  if (key === 'firstnumber') return /^\s*(?:\d+|auto)\s*$/.test(value);
  return HARMLESS.test(key);
}

/** The value of an option, or null if the listing does not have it. */
export const listingOption = ({ options }: Pick<ListingNode, 'options'>, name: string) =>
  options.find(({ key }) => key === name)?.value.trim() ?? null;
