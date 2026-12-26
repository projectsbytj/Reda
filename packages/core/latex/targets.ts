/**
 * Finds everything in a document that a reference can point to, and numbers it as LaTeX does.
 *
 * LaTeX itself writes the numbers of all labels into a file. That file has no numbers for
 * parts without a label, and it is as old as the last PDF. So Reda also counts, and uses its
 * own numbers as long as they agree with those of LaTeX.
 */

import { activeSources, activeText, readVersions } from './versions.ts';
import type { DocumentInfo } from '../project/documentInfo.ts';
import { findCommands, groupEnd } from './commands.ts';
import { listingOptions } from './listing.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import { NOT_COUNTED } from './tableGrid.ts';
import { visibleText } from './visibleText.ts';

/** "part" is a part of a figure, such as (a), and "listing" is program code. */
export type TargetKind = 'heading' | 'figure' | 'part' | 'table' | 'listing' | 'equation' | 'item';

export interface Target extends Range {
  kind: TargetKind;
  /** For headings: 0 for a chapter, 1 for a section and so on. Otherwise null. */
  level: number | null;
  /** LaTeX code of the heading, the caption or the equation. */
  title: string;
  labels: string[];
  /** False for \section* and everything else without a number. */
  isNumbered: boolean;
  /** Where a label can be added. */
  labelAt: number;
  /** True for a listing: its label is an option, and not a command. */
  isLabelOption?: boolean;
  /** Only for a part of a figure: its letter, and what the whole figure is called. */
  part?: { letter: string; figureLabel: string | null; figureTitle: string };
}

/** A place where another file belongs. */
export interface Include {
  kind: 'include';
  /** The name in the document, usually without its ending. */
  name: string;
}

/** A target with its place in the document. */
export interface PlacedTarget extends Target {
  file: string;
  /** As in the PDF, or null if it is not known or if there is none. */
  number: string | null;
}

/** How a document counts: "chapters" for reports and books, null for unknown classes. */
type Numbering = 'sections' | 'chapters' | null;

/** The numbers reached at some place in the document. */
interface Counters {
  headings: number[];
  figure: number;
  table: number;
  listing: number;
  equation: number;
}

/** A document at its last compile, prepared so that it can be numbered at every keystroke. */
export interface KnownDocument {
  info: DocumentInfo;
  /** The kinds for which Reda counts like LaTeX. */
  trusted: ReadonlySet<TargetKind>;
  /** What each file contains. */
  items: ReadonlyMap<string, readonly (Target | Include)[]>;
}

const FLOAT = /^\\begin\s*\{(figure|table|longtable)\*?\}/;
/** Program code from a file or written in the document, which has its caption as an option. */
const LISTING = /^\\(?:lstinputlisting|begin\s*\{lstlisting\})\s*/;
const UNNUMBERED_ROW = /\\(?:nonumber|notag|tag\*?)(?![a-zA-Z])/;
/** Commands that change how LaTeX counts, so that only its own numbers are right. */
const CUSTOM =
  /\\(?:numberwithin|counterwithin|counterwithout|setcounter|addtocounter|appendix|appendices|frontmatter|subequations)(?![a-zA-Z])|\\renewcommand\s*\*?\s*\{?\\the|\\begin\s*\{subequations\}|\bnumberbychapter\b/;

/** Finds the targets of one file and the places of other files, in the order of the text. */
export function findTargets(
  text: string,
  nodes: readonly LatexNode[] = scanLatex(text),
): (Target | Include)[] {
  const found: (Target | Include)[] = [];
  let heading: Target | null = null;
  const lists = nodes.filter((node) => node.kind === 'list');
  let done = 0;
  for (const node of nodes) {
    const { from, to } = node;
    // Parts of a caption were read together with the figure.
    if (from < done) continue;
    const code = text.slice(from, to);
    if (node.kind === 'heading') {
      const isNumbered = !/^\\[a-z]+\*/.test(code) && !code.startsWith('\\part');
      const title = text.slice(node.inner.from, node.inner.to);
      heading = {
        kind: 'heading',
        from,
        to,
        level: node.level,
        title: title.replace(/\s*\\label\s*\{[^{}]*\}/g, ''),
        labels: labelsIn(title),
        isNumbered,
        labelAt: to,
      };
      found.push(heading);
      done = to;
    } else if (node.kind === 'figure' || node.kind === 'table' || FLOAT.test(code)) {
      const float = readFloat(text, node);
      if (float) found.push(float, ...readParts(text, node, float));
      done = to;
    } else if (LISTING.test(code)) {
      const listing = readListingTarget(text, node);
      if (listing) found.push(listing);
      done = to;
    } else if (node.kind === 'math' && node.environment) {
      found.push(...readEquations(text, node, node.environment, node.body));
    } else if (node.kind === 'chip') {
      const include = /^\\(?:input|include|subfile)\s*\{([^{}]+)\}/.exec(code)?.[1];
      if (include) found.push({ kind: 'include', name: include.trim() });
      const label = /^\\label\s*\{([^{}]*)\}/.exec(code)?.[1];
      if (label === undefined) continue;
      const list = lists.findLast((part) => part.from < from && to < part.to);
      const index = list?.items.findLastIndex(({ marker }) => marker.to <= from) ?? -1;
      if (list && list.name === 'enumerate' && index >= 0) {
        const item = { from: list.items[index]!.marker.to, to: list.items[index + 1]?.marker.from };
        const title = text.slice(item.from, item.to ?? list.end.from);
        found.push({
          kind: 'item',
          from,
          to,
          level: null,
          title: title.replace(/\\label\s*\{[^{}]*\}/g, '').trim(),
          labels: [label],
          isNumbered: true,
          labelAt: to,
        });
      } else heading?.labels.push(label);
    }
  }
  return found;
}

const labelsIn = (code: string): string[] =>
  findCommands(code, /^label$/).flatMap(({ args }) =>
    args[0] ? [code.slice(args[0].from, args[0].to).trim()] : [],
  );

/** Reads a figure or table. Null if it has no caption, and therefore no number. */
function readFloat(text: string, node: Range): Target | null {
  const code = text.slice(node.from, node.to);
  const name = FLOAT.exec(code)?.[1];
  if (!name) return null;
  // Smaller figures in a figure have captions and labels of their own.
  const outer = code.replace(
    /\\begin\s*\{(subfigure|subtable|minipage)\}[\s\S]*?\\end\s*\{\1\}/g,
    (inner) => ' '.repeat(inner.length),
  );
  const caption = findCommands(outer, /^caption\*?$/)[0];
  const title = caption?.args[0];
  if (!caption || !title) return null;
  return {
    kind: name === 'figure' ? 'figure' : 'table',
    from: node.from,
    to: node.to,
    level: null,
    title: code.slice(title.from, title.to).trim(),
    labels: labelsIn(outer),
    isNumbered: caption.name === 'caption',
    labelAt: node.from + caption.to,
  };
}

/** Reads program code. Null if it has no caption, and therefore no number. */
function readListingTarget(text: string, node: Range): Target | null {
  const start = node.from + LISTING.exec(text.slice(node.from, node.to))![0].length;
  const end = text[start] === '[' ? groupEnd(text, start + 1, ']', node.to) : null;
  if (end === null) return null;
  const options = listingOptions(text, { from: start + 1, to: end });
  const caption = options.find(({ key }) => key === 'caption');
  if (!caption) return null;
  // caption={[short]{long}} has a second caption for the list of listings.
  const short = /^\s*\[[^\]]*\]/.exec(caption.value)?.[0] ?? '';
  const title = caption.value.slice(short.length).trim();
  const label = options.find(({ key }) => key === 'label')?.value.trim();
  return {
    kind: 'listing',
    from: node.from,
    to: node.to,
    level: null,
    title,
    labels: label ? [label] : [],
    // An empty caption is no caption for this package, so it does not count.
    isNumbered: title !== '',
    labelAt: options.at(-1)!.to,
    isLabelOption: true,
  };
}

/**
 * Finds the parts of a figure that LaTeX numbers, such as "2a". The caption gives a part its
 * letter, so one without a caption has no number.
 */
function readParts(text: string, node: Range, figure: Target): Target[] {
  const parts: Target[] = [];
  if (figure.kind !== 'figure' || !figure.isNumbered) return parts;
  const code = text.slice(node.from, node.to);
  const environment = /\\begin\s*\{subfigure\}[\s\S]*?\\end\s*\{subfigure\}/g;
  for (const match of withoutComments(code).matchAll(environment)) {
    const part = code.slice(match.index, match.index + match[0].length);
    const caption = findCommands(part, /^caption$/)[0];
    const title = caption?.args[0];
    if (!caption || !title) continue;
    const from = node.from + match.index;
    parts.push({
      kind: 'part',
      from,
      to: from + part.length,
      level: null,
      title: part.slice(title.from, title.to).trim(),
      labels: labelsIn(part),
      isNumbered: true,
      labelAt: from + caption.to,
      part: {
        letter: String.fromCharCode(97 + parts.length),
        figureLabel: figure.labels[0] ?? null,
        figureTitle: figure.title,
      },
    });
  }
  return parts;
}

/** Reads an equation; one with several lines has a number for each of them. */
function readEquations(text: string, node: Range, environment: string, body: Range): Target[] {
  if (environment.endsWith('*') || /^(?:math|displaymath)$/.test(environment)) return [];
  const isSingle = environment === 'equation' || environment === 'multline';
  const rows = isSingle ? [body] : splitRows(text, body);
  return rows.map((row) => {
    const code = text.slice(row.from, row.to);
    const space = /^\s*/.exec(code)![0].length;
    return {
      kind: 'equation',
      from: node.from,
      to: node.to,
      level: null,
      title: code
        .replace(/\\label\s*\{[^{}]*\}|\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
        .replace(isSingle ? /^$/ : /&/g, '')
        .trim(),
      labels: labelsIn(code),
      isNumbered: !UNNUMBERED_ROW.test(code),
      labelAt: row.from + (isSingle ? 0 : space),
    };
  });
}

/** Splits the lines of an equation at each "\\" that is not in a part such as a matrix. */
function splitRows(text: string, body: Range): Range[] {
  const rows: Range[] = [];
  let from = body.from;
  let depth = 0;
  for (let at = body.from; at < body.to; at++) {
    const char = text[at];
    if (char === '{') depth++;
    else if (char === '}') depth--;
    if (char !== '\\') continue;
    const rest = text.slice(at, at + 7);
    if (rest.startsWith('\\begin{')) depth++;
    else if (rest.startsWith('\\end{')) depth--;
    else if (rest.startsWith('\\\\') && depth === 0) {
      rows.push({ from, to: at });
      from = at + 2;
    }
    at++;
  }
  // After the last "\\" there can be nothing, which still is a line for LaTeX.
  rows.push({ from, to: body.to });
  return rows;
}

/** Counts one target. Returns its number, or null if it has none. */
function count(counters: Counters, numbering: Numbering, target: Target): string | null {
  if (!numbering || !target.isNumbered || target.kind === 'item') return null;
  const first = numbering === 'chapters' ? 0 : 1;
  const { headings } = counters;
  if (target.kind === 'heading') {
    const level = target.level!;
    // Reports number one level less than articles, because they also have chapters.
    if (level < first || level > first + 2) return null;
    headings.length = Math.max(headings.length, level + 1);
    for (let index = 0; index < level; index++) headings[index] ??= 0;
    headings[level] = (headings[level] ?? 0) + 1;
    headings.length = level + 1;
    if (level === 0) Object.assign(counters, { figure: 0, table: 0, listing: 0, equation: 0 });
    return headings.slice(first).join('.');
  }
  // A part belongs to the figure before it, which was counted already.
  if (target.kind !== 'part') counters[target.kind]++;
  const chapter = numbering === 'chapters' ? `${headings[0] ?? 0}.` : '';
  const number = counters[target.kind === 'part' ? 'figure' : target.kind];
  return `${chapter === '0.' ? '' : chapter}${number}${target.part?.letter ?? ''}`;
}

/** Finds the class of a document, which decides how it counts. */
function numberingOf(text: string): Numbering {
  const command = findCommands(text, /^documentclass$/)[0];
  const name = command?.args[0] ? text.slice(command.args[0].from, command.args[0].to).trim() : '';
  if (/^(?:article|scrartcl|extarticle|amsart|elsarticle)$/.test(name)) return 'sections';
  return /^(?:report|book|scrreprt|scrbook|extreport|extbook)$/.test(name) ? 'chapters' : null;
}

/** Finds a file that a document includes, by the name in the document. */
function resolveName(name: string, rootFile: string, files: ReadonlyMap<string, unknown>) {
  const parts = rootFile.split('/').slice(0, -1);
  for (const part of name.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  const file = parts.join('/');
  return [file, `${file}.tex`].find((candidate) => files.has(candidate)) ?? null;
}

/** Goes through all files of a document in the order of the PDF. */
function walk(
  files: KnownDocument['items'],
  rootFile: string,
  numbering: Numbering,
  visit: (file: string, target: Target, number: string | null) => void,
): void {
  const counters: Counters = { headings: [], figure: 0, table: 0, listing: 0, equation: 0 };
  const visited = new Set<string>();
  const read = (file: string) => {
    if (visited.has(file)) return;
    visited.add(file);
    for (const item of files.get(file) ?? []) {
      if (item.kind !== 'include') visit(file, item, count(counters, numbering, item));
      else {
        const included = resolveName(item.name, rootFile, files);
        if (included) read(included);
      }
    }
  };
  read(rootFile);
}

/** Replaces comments with spaces, so that all positions stay the same. */
const withoutComments = (text: string) =>
  text.replace(/(?<!\\)%.*$/gm, (comment) => ' '.repeat(comment.length));

/** Prepares what is known about a document after a compile. */
export function knowDocument(info: DocumentInfo): KnownDocument {
  const sources = activeSources(info.sources, info.rootFile);
  const items = new Map(sources.map(({ file, text }) => [file, findTargets(text)]));
  const trusted = new Set<TargetKind>();
  const root = info.sources.find(({ file }) => file === info.rootFile)?.text ?? '';
  const numbering = numberingOf(root);
  // Without a caption, Reda does not count a long table, and this code tells LaTeX the same.
  const isCustom = (text: string) =>
    CUSTOM.test(withoutComments(text).replaceAll(`${NOT_COUNTED}\\begin{longtable}`, ''));
  if (numbering && !info.sources.some(({ text }) => isCustom(text))) {
    for (const kind of ['heading', 'figure', 'part', 'table', 'listing', 'equation'] as const)
      trusted.add(kind);
    // Packages can change the numbers too, which shows when they differ from those of LaTeX.
    walk(items, info.rootFile, numbering, (_file, target, number) => {
      for (const label of target.labels) {
        const known = info.labels[label];
        if (known !== undefined && known !== number) trusted.delete(target.kind);
      }
    });
  }
  return { info, trusted, items };
}

/**
 * Takes over the numbers of an older state, after a compile that failed. LaTeX has written
 * none for the text of now, so a comparison would only find differences.
 */
export function keepNumbers(old: KnownDocument, info: DocumentInfo): KnownDocument {
  const { labels, citations } = old.info;
  return { ...knowDocument({ ...info, labels, citations }), trusted: old.trusted };
}

/**
 * Finds all targets of a document with their numbers.
 *
 * @param openFile The file in the editor.
 * @param text Its text now, which is newer than that of the last compile.
 * @param nodes The parts of that text.
 */
export function numberDocument(
  { info, trusted, items }: KnownDocument,
  openFile: string,
  text: string,
  nodes?: readonly LatexNode[],
): PlacedTarget[] {
  const files = new Map(items);
  const isRoot = openFile === info.rootFile;
  const root = isRoot ? text : info.sources.find(({ file }) => file === info.rootFile)?.text;
  const active = activeText(text, readVersions(root ?? ''));
  files.set(openFile, findTargets(active, active === text ? nodes : undefined));
  const targets: PlacedTarget[] = [];
  walk(files, info.rootFile, numberingOf(root ?? ''), (file, target, own) => {
    const known = target.labels.map((label) => info.labels[label]).find(Boolean);
    const number = trusted.has(target.kind) ? own : target.isNumbered ? (known ?? null) : null;
    targets.push({ ...target, file, number });
  });
  return targets;
}

const NAME_OF_KIND: Record<TargetKind, string> = {
  heading: 'Section',
  figure: 'Figure',
  part: 'Figure',
  table: 'Table',
  listing: 'Listing',
  equation: 'Equation',
  item: 'Item',
};

/** The word that goes before a reference, such as "Figure". */
export function targetName({ kind, level }: Target): string {
  return kind === 'heading' && level === 0 ? 'Chapter' : NAME_OF_KIND[kind];
}

/** The title of a target as plain text. An equation stays LaTeX. */
export function targetTitle({ kind, title, part }: Target): string {
  // Many parts have only a letter, so the list says which figure it is.
  if (part && !title) return `Part of: ${visibleText(part.figureTitle).trim()}`;
  return kind === 'equation' ? title.replace(/\s+/g, ' ') : visibleText(title).trim();
}
