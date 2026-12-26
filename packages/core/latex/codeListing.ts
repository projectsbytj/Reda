/**
 * Program code from a file: inserting it with \lstinputlisting, the settings it needs, and what
 * the card of the visual view changes in the code.
 *
 * Like figure.ts, these functions only calculate changes, and only of the characters they are
 * about, so options that Reda does not know stay as they are.
 */

import { characterCode } from './characterTable.ts';
import { findCommands, preambleOf } from './commands.ts';
import { insertFloat, loadPackage } from './insertFloat.ts';
import { listingOption, type ListingNode, type ListingOption } from './listing.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/**
 * The language of a file by its ending, with the names of the package listings. It was checked
 * with the compiler in Reda that it knows each of them; an unknown one stops LaTeX.
 */
const LANGUAGES: Readonly<Record<string, string>> = {
  m: 'Matlab',
  py: 'Python',
  // The language of an Arduino is C++ with a few functions of its own.
  ino: 'C++',
  cpp: 'C++',
  cc: 'C++',
  cxx: 'C++',
  h: 'C++',
  hpp: 'C++',
  c: 'C',
  cs: '[Sharp]C',
  java: 'Java',
  r: 'R',
  sql: 'SQL',
  sh: 'bash',
  bash: 'bash',
  bat: 'command.com',
  html: 'HTML',
  xml: 'XML',
  f: 'Fortran',
  f90: 'Fortran',
  f95: 'Fortran',
  rb: 'Ruby',
  pl: 'Perl',
  php: 'PHP',
  go: 'Go',
  swift: 'Swift',
  scala: 'Scala',
  hs: 'Haskell',
  lua: '[5.3]Lua',
  vhd: 'VHDL',
  vhdl: 'VHDL',
  v: 'Verilog',
  tcl: 'tcl',
  gp: 'Gnuplot',
  gnuplot: 'Gnuplot',
};

/** Files that the package has no language for. They are printed without bold words. */
const PLAIN = [
  ...['jl', 'js', 'mjs', 'ts', 'jsx', 'tsx', 'rs', 'kt', 'dart', 'ps1', 'css', 'json', 'yaml'],
  ...['yml', 'toml', 'ini', 'cfg', 'st', 'scl', 'sv', 'asm', 's', 'gcode', 'nc', 'cir', 'sp'],
];

/** The endings of files that Reda takes for program code, without the dot. */
export const CODE_ENDINGS: readonly string[] = [...Object.keys(LANGUAGES), ...PLAIN];

/** Endings that can also be chosen, but that mean something else when dropped into the text. */
export const TEXT_ENDINGS: readonly string[] = ['txt', 'log', 'md'];

/** The ending of a file in small letters, without the dot. */
const endingOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** True if a file with this name holds program code. */
export const isCodeFile = (name: string) => CODE_ENDINGS.includes(endingOf(name));

/** True if Reda can print a file with this name as program code. */
export const isPrintable = (name: string) =>
  isCodeFile(name) || TEXT_ENDINGS.includes(endingOf(name));

/** The language that listings has for a file, or null. */
export const languageOf = (name: string): string | null => LANGUAGES[endingOf(name)] ?? null;

/** A comma or bracket in a value would end it. */
const optionValue = (value: string) => (/[[\],=]/.test(value) ? `{${value}}` : value);

/** Which lines of a file are shown. The numbers start at 1, and both ends are included. */
export interface LineRange {
  first: number;
  /** Null for the end of the file. */
  last: number | null;
}

/** What is known about a file that is inserted. */
export interface CodeFile {
  /** Its path from the folder of the main document, with "/". */
  path: string;
  /** True if it has characters that need \lstset{literate=...}; see hasWideCharacters. */
  hasWideCharacters: boolean;
}

/** Settings that print code in a small font, with line numbers and without lost ends of lines. */
const SETTINGS = String.raw`\lstset{basicstyle=\ttfamily\small, columns=fullflexible, keepspaces=true,
  breaklines=true, numbers=left, numberstyle=\scriptsize, frame=single,
  showstringspaces=false, tabsize=4}`;

/** Characters that LaTeX's own typewriter font does not have, although programs use them. */
const SYMBOLS = 'αβγδεζηθικλμνξοπρςστυφχψωϑϕϵ∂∇∆∑∏∫∈∝≤≥≠≈≡±⇒⇐⇔↔∘⋅′″ℓ⁰⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉';
/** Lines that programs draw in comments, with what looks most like them. */
const DRAWN = new Map([
  ['─', '-'],
  ['│', '|'],
  ['═', '='],
]);

/** Writes how to print each symbol, a few to a line. */
function symbolCode(): string {
  const codes = [
    ...[...SYMBOLS].map((char) => `{${char}}{{\\ensuremath{${characterCode(char)!.math!}}}}1`),
    ...[...DRAWN].map(([char, code]) => `{${char}}{{${code}}}1`),
  ];
  const lines: string[] = [];
  for (let at = 0; at < codes.length; at += 4) lines.push(`  ${codes.slice(at, at + 4).join(' ')}`);
  return lines.join('\n');
}

/**
 * Lets listings print characters beyond the first 255, such as Ω, σ and –.
 *
 * The package only knows 256 characters. XeTeX prints others at once, while the package still
 * collects the letters before them, so they end up at the wrong place. These lines tell the
 * package to collect them too. Which symbols the font lacks was measured; see docs/FINDINGS.md.
 */
const wideCharacters =
  () => String.raw`% Characters such as Ω, σ and – at the right place in program code
\makeatletter
\ifdefined\Umathchar\lst@AddToHookAtTop{SelectCharTable}{\count@="100 \loop
  \catcode\count@=\active \begingroup\lccode${'`'}\~=\count@ \lccode${'`'}\/=\count@
  \lowercase{\endgroup\def~{\lst@ProcessLetter/}}\advance\count@ 1 \ifnum\count@<"3000 \repeat}\fi
\makeatother
\lstset{literate=
${symbolCode()}}`;

/** True if a file has characters that listings prints at the wrong place without help. */
export const hasWideCharacters = (code: string) => /[\u0100-\u2fff]/.test(code);

/** Packages that load listings themselves. */
const LOADS_LISTINGS = /^(?:listings|listingsutf8|lstautogobble|mcode|matlab-prettifier|showexpl)$/;

/** True if the settings of a document let listings print every character at its place. */
export const printsWideCharacters = (settings: string) =>
  findCommands(settings, /^lst@AddToHook(?:AtTop)?$/).length > 0;

/** The last command that loads the package listings, or null. */
function loadOfListings(settings: string): Range | null {
  const load = findCommands(settings, /^(?:usepackage|RequirePackage)$/).findLast(({ args }) =>
    settings
      .slice(args[0]?.from, args[0]?.to)
      .split(',')
      .some((name) => LOADS_LISTINGS.test(name.trim())),
  );
  return load ?? null;
}

/**
 * Adds what program code needs to the settings of a document, as far as it is missing.
 *
 * Settings that the user wrote always count: a \lstset of their own is never changed, and these
 * lines go above it, so that theirs win.
 *
 * @param settings The text up to \begin{document}.
 * @param hasCode True if the document prints other code already, which must not change its look.
 */
export function prepareListings(
  settings: string,
  { needsWide, hasCode = false }: { needsWide: boolean; hasCode?: boolean },
): TextChange | null {
  const wide = needsWide && !printsWideCharacters(settings) ? [wideCharacters()] : [];
  const load = loadOfListings(settings);
  const hasSetup = findCommands(settings, /^(?:lstset|lstdefinestyle)$/).length > 0;
  const setup = [...(hasSetup || (load && hasCode) ? [] : [SETTINGS]), ...wide];
  if (!load) return loadPackage(settings, 'listings', setup.join('\n') || undefined);
  if (setup.length === 0) return null;
  // Behind the command on its line there can be a comment or another command.
  const end = settings.indexOf('\n', load.to);
  const lineEnd = end === -1 ? settings.length : end;
  const isAlone = /^\s*(?:%.*)?$/.test(settings.slice(load.to, lineEnd));
  const at = isAlone ? lineEnd : load.to;
  return { from: at, to: at, insert: `\n${setup.join('\n')}${isAlone ? '' : '\n'}` };
}

/** The settings of the open file, or null for a file that is included in another one. */
function settingsOf(text: string): string | null {
  const range = preambleOf(text);
  return range && text.slice(0, range.to);
}

/**
 * Inserts the code of a file near the cursor, with the cursor in its empty caption.
 *
 * @param isUsed Tells which labels the other files of the document have.
 */
export function insertListing(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  { path, hasWideCharacters: needsWide }: CodeFile,
  isUsed: (label: string) => boolean = () => false,
): TextEdit | null {
  const language = languageOf(path);
  const start = language ? `language=${optionValue(language)}, ` : '';
  const edit = insertFloat(text, nodes, selection, {
    beforeCaption: `\\lstinputlisting[${start}caption={`,
    afterCaption: `}, label=${newListingLabel(text, path, isUsed)}]{${path}}`,
    package: null,
  });
  if (!edit) return null;
  const settings = settingsOf(text);
  const prepared =
    settings &&
    prepareListings(settings, {
      needsWide,
      hasCode: /\\(?:begin\s*\{lstlisting\}|lstinputlisting|lstinline)/.test(text),
    });
  if (!prepared) return edit;
  return {
    changes: [prepared, ...edit.changes],
    cursor: edit.cursor! + prepared.insert.length,
  };
}

/** Names a label after a file, such as "lst:beam". */
function newListingLabel(text: string, path: string, isUsed: (label: string) => boolean): string {
  const name = path.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
  const slug = name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'code';
  const isTaken = (label: string) =>
    isUsed(label) ||
    text.includes(`{${label}}`) ||
    new RegExp(`=\\s*${label}\\s*[,\\]]`).test(text);
  let label = `lst:${slug}`;
  for (let number = 2; isTaken(label); number++) label = `lst:${slug}-${number}`;
  return label;
}

/** The path of the file, as it is written in the document. */
export const listingFile = (text: string, { path }: ListingNode) =>
  text.slice(path.from, path.to).trim();

/** Which lines the listing shows. Null if it shows all of them. */
export function listingLines(node: ListingNode): LineRange | null {
  const first = Number(listingOption(node, 'firstline') ?? 1);
  const last = listingOption(node, 'lastline');
  if (first <= 1 && last === null) return null;
  return { first: Math.max(1, first), last: last === null ? null : Number(last) };
}

/** The number that the PDF prints beside the first line that is shown. */
export function firstLineNumber(node: ListingNode): number {
  const number = listingOption(node, 'firstnumber');
  return number === null || number === 'auto' ? 1 : Number(number);
}

/**
 * Changes, adds or removes options. The others keep their places and their style.
 *
 * @param wanted The new values. Null removes an option.
 */
function changeOptions(
  text: string,
  { options, optionList, optionsAt }: ListingNode,
  wanted: Readonly<Record<string, string | null>>,
): TextEdit | null {
  const changes: TextChange[] = [];
  const isRemoved = ({ key }: ListingOption) => wanted[key] === null;
  let isFirst = true;
  for (const [index, option] of options.entries()) {
    const value = wanted[option.key];
    if (isRemoved(option)) {
      // One comma goes too: the one before the option, or the one behind it for the first.
      const range = isFirst
        ? { from: option.from, to: options[index + 1]?.from ?? option.to }
        : { from: options[index - 1]!.to, to: option.to };
      changes.push({ ...range, insert: '' });
      continue;
    }
    isFirst = false;
    if (value === undefined || value === option.value.trim()) continue;
    changes.push({ from: option.from, to: option.to, insert: `${option.key}=${value}` });
  }

  const added = Object.entries(wanted)
    .filter(([key, value]) => value !== null && !options.some((option) => option.key === key))
    .map(([key, value]) => `${key}=${value}`);
  if (added.length > 0) {
    const last = options.at(-1);
    const isAnyLeft = options.some((option) => !isRemoved(option));
    const beforeLast = options.at(-2);
    // A list with one option on each line goes on like this.
    const gap = last && beforeLast ? text.slice(beforeLast.to, last.from) : ', ';
    const separator = /^,\s+$/.test(gap) ? gap : ', ';
    const code = added.join(separator);
    if (!optionList) changes.push({ from: optionsAt, to: optionsAt, insert: `[${code}]` });
    else {
      const at = last?.to ?? optionList.from;
      changes.push({ from: at, to: at, insert: isAnyLeft ? separator + code : code });
    }
  } else if (optionList && options.length > 0 && options.every(isRemoved)) {
    return { changes: [{ from: optionList.from - 1, to: optionList.to + 1, insert: '' }] };
  }
  return changes.length > 0 ? { changes } : null;
}

/**
 * Chooses the lines that are shown. The PDF numbers them as in the file, because a reader
 * looks for "line 40" in the file too.
 *
 * @param lines Null for the whole file.
 */
export function setListingLines(
  text: string,
  node: ListingNode,
  lines: LineRange | null,
): TextEdit | null {
  const first = lines && lines.first > 1 ? String(lines.first) : null;
  return changeOptions(text, node, {
    firstline: first,
    lastline: lines && lines.last !== null ? String(lines.last) : null,
    firstnumber: first,
  });
}

/** Shows another file. The language follows its ending; caption, label and look stay. */
export function setListingFile(text: string, node: ListingNode, path: string): TextEdit {
  const language = languageOf(path);
  const old = languageOf(listingFile(text, node));
  const written = listingOption(node, 'language');
  // A language that the user chose for the old file says nothing about the ending.
  const isOwn = written !== null && written !== old;
  const edit = changeOptions(text, node, {
    ...(!isOwn && { language: language && optionValue(language) }),
    // The lines of the old file mean nothing in the new one.
    ...{ firstline: null, lastline: null, firstnumber: null },
  });
  return { changes: [...(edit?.changes ?? []), { ...node.path, insert: path }] };
}

/** Adds an empty caption with the cursor in it. */
export function addListingCaption(text: string, node: ListingNode): TextEdit | null {
  if (node.caption) return { changes: [], cursor: node.caption.from };
  const edit = changeOptions(text, node, { caption: '{}' });
  const change = edit?.changes[0];
  if (!change) return null;
  return { ...edit, cursor: change.from + change.insert.lastIndexOf('}') };
}

/** A file with program code that a document prints. */
export interface ListedFile extends Range {
  path: string;
  /** The command, such as "lstinputlisting". */
  command: string;
  language: string | null;
}

const FILE_COMMANDS =
  /^(?:lstinputlisting|inputminted|verbatiminput|VerbatimInput|BVerbatimInput)\*?$/;

/** Lists the files with program code that a text prints, also with other packages. */
export function listedFiles(text: string): ListedFile[] {
  return findCommands(text, FILE_COMMANDS).flatMap(({ name, args, optional, from, to }) => {
    const range = args.at(-1);
    const path = range ? text.slice(range.from, range.to).trim() : '';
    // A name with a command in it is only known to LaTeX.
    if (!path || /[\\{}#\n]/.test(path)) return [];
    const options = optional ? text.slice(optional.from, optional.to) : '';
    const language = /(?:^|,)\s*language\s*=\s*\{?((?:\[[^\]]*\])?[^,{}]*)/.exec(options)?.[1];
    return [{ from, to, path, command: name.replace('*', ''), language: language?.trim() ?? null }];
  });
}

/**
 * True if a change of a file can change the PDF. A folder can also hold programs that have nothing
 * to do with the document, and these need no compile.
 *
 * It only compares the names of files, because a compile too many is no harm.
 *
 * @param texts The LaTeX files of the document.
 */
export function canChangePdf(texts: readonly string[], file: string): boolean {
  // A text file can also hold the numbers of a plot.
  if (!isPrintable(file) || endingOf(file) === 'txt') return true;
  const nameOf = (path: string) => path.replace(/^.*[/\\]/, '').toLowerCase();
  return texts.some((text) =>
    listedFiles(text).some((listed) => nameOf(listed.path) === nameOf(file)),
  );
}
