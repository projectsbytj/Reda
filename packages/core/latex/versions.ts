/**
 * Several versions of one document, such as "Full" and "Short".
 *
 * The settings of the main document say which version is made. A passage can be in only one
 * version: \onlyin{Short}{...} within a paragraph, or \ifversion{Short} ... \fi around whole
 * lines. Both are normal LaTeX, so the document also works without Reda.
 *
 * Two forms are needed. \fi around lines works for everything, also for code listings, and
 * errors keep their line numbers. It would swallow spaces in the middle of a sentence.
 */

import { findCommands } from './commands.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

export interface Versions {
  names: string[];
  /** The one that is made. */
  current: string;
}

/** A part of the text that is in only one version. */
export interface Passage extends Range {
  version: string;
  /** The text itself, without the commands. */
  inner: Range;
  /** Whether it takes complete lines. */
  isBlock: boolean;
}

export type VersionChange = { kind: 'add' | 'remove' | 'show'; name: string };

const LIST = /^% Versions of this document: (.*)$/m;
const CURRENT = /\\newcommand\{\\docversion\}\{([^{}]*)\}/;
/** Everything that Reda writes in the settings. */
const DEFINITION = /\n?% Versions of this document:[\s\S]*?\\ExplSyntaxOff/;

/** Lines in the settings that belong to the versions, and that nobody has to see. */
export const isVersionCode = (code: string) =>
  /\\(?:docversion|onlyin|ifversion|ExplSyntaxO|str_if_eq|if_int_compare)/.test(code);

const definition = ({ names, current }: Versions) =>
  [
    `% Versions of this document: ${names.join(', ')}`,
    `\\newcommand{\\docversion}{${current}}`,
    '\\ExplSyntaxOn',
    '\\NewExpandableDocumentCommand{\\onlyin}{m +m}{\\str_if_eq:eeT{\\docversion}{#1}{#2}}',
    '\\cs_new:Npn \\ifversion #1 {\\if_int_compare:w 0 = \\str_if_eq:eeTF {\\docversion}{#1}{0}{1} \\exp_stop_f:}',
    '\\ExplSyntaxOff',
  ].join('\n');

/** Reads the versions from the main document. Returns null if it has none. */
export function readVersions(mainText: string): Versions | null {
  const code = DEFINITION.exec(mainText)?.[0];
  const list = code && LIST.exec(code)?.[1];
  const current = code && CURRENT.exec(code)?.[1];
  if (!list || current === undefined) return null;
  const names = list.split(',').map((name) => name.trim());
  return { names, current };
}

/** Says what is wrong with a new name; null if nothing is. */
export function problemWithVersion(name: string, versions: Versions | null): string | null {
  if (!/^[\p{L}\d][\p{L}\d -]*$/u.test(name))
    return 'Use only letters, digits, spaces and hyphens.';
  if (versions?.names.some((known) => known.toLowerCase() === name.toLowerCase())) {
    return 'There is a version with this name already.';
  }
  return null;
}

/** Adds, removes or shows a version. Returns null if that is not possible. */
export function changeVersions(mainText: string, { kind, name }: VersionChange): TextEdit | null {
  const versions = readVersions(mainText);
  if (kind === 'add') {
    if (problemWithVersion(name, versions)) return null;
    if (!versions) {
      const documentClass = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^}]*\}[^\n]*/.exec(mainText);
      if (!documentClass) return null;
      const at = documentClass.index + documentClass[0].length;
      const insert = `\n${definition({ names: [name], current: name })}`;
      return { changes: [{ from: at, to: at, insert }] };
    }
  }
  if (!versions || (kind !== 'add' && !versions.names.includes(name))) return null;
  const { index, 0: old } = DEFINITION.exec(mainText)!;
  const names =
    kind === 'add'
      ? [...versions.names, name]
      : versions.names.filter((known) => kind === 'show' || known !== name);
  const current =
    kind === 'show' ? name : names.includes(versions.current) ? versions.current : names[0];
  const start = old.startsWith('\n') ? '\n' : '';
  const insert = current === undefined ? '' : start + definition({ names, current });
  return { changes: [{ from: index, to: index + old.length, insert }] };
}

/** The text of the document, without its settings. */
function bodyOf(text: string): Range {
  const begin = /\\begin\s*\{document\}/.exec(text);
  return { from: begin ? begin.index + begin[0].length : 0, to: text.length };
}

/** Finds all passages that are in only one version. */
export function findPassages(text: string): Passage[] {
  if (!/\\(?:onlyin|ifversion)\b/.test(text)) return [];
  const found: Passage[] = [];
  for (const { name, from, args } of findCommands(
    text,
    /^(?:onlyin|ifversion|fi)$/,
    bodyOf(text),
  )) {
    const open = found.at(-1);
    if (name === 'fi') {
      if (open?.isBlock && open.to === -1) {
        open.inner.to = text.lastIndexOf('\n', from) + 1 || from;
        open.to = from + '\\fi'.length;
      }
      continue;
    }
    if (!args[0] || (open?.isBlock && open.to === -1)) continue;
    const version = text.slice(args[0].from, args[0].to);
    if (name === 'onlyin') {
      if (!args[1] || (open && from < open.to)) continue;
      const inner = { from: args[1].from, to: args[1].to };
      found.push({ version, from, to: inner.to + 1, inner, isBlock: false });
    } else {
      const inner = { from: args[0].to + 1, to: -1 };
      found.push({ version, from, to: -1, inner, isBlock: true });
    }
  }
  return found.filter(({ to }) => to !== -1);
}

const blank = (code: string) => code.replace(/[^\n]/g, ' ');

/**
 * Replaces the passages of the other versions, and the commands around those of this one, with
 * spaces. Every position stays the same.
 */
export function activeText(text: string, versions: Versions | null): string {
  if (!versions) return text;
  let result = '';
  let at = 0;
  for (const { version, from, to, inner } of findPassages(text)) {
    const kept = version === versions.current ? inner : { from: to, to };
    result += text.slice(at, from) + blank(text.slice(from, kept.from));
    result += text.slice(kept.from, kept.to) + blank(text.slice(kept.to, to));
    at = to;
  }
  return result + text.slice(at);
}

/** Leaves out the text of other versions in all files of a document. */
export function activeSources<T extends { file: string; text: string }>(
  sources: readonly T[],
  rootFile: string,
): T[] {
  const versions = readVersions(sources.find(({ file }) => file === rootFile)?.text ?? '');
  return sources.map((source) => ({ ...source, text: activeText(source.text, versions) }));
}

/** Parts that only whole lines can be around. */
const isLarge = (node: LatexNode) =>
  node.kind === 'list' ||
  node.kind === 'heading' ||
  node.kind === 'block' ||
  node.kind === 'figure' ||
  node.kind === 'table' ||
  node.kind === 'listing' ||
  (node.kind === 'math' && node.display);

/**
 * Puts the selection in only one version, or in all of them again.
 *
 * @param version Null for all versions.
 * @returns Null if that is not possible, for example because a part of the selection is in one
 *   version already.
 */
export function setVersionOf(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  version: string | null,
): TextEdit | null {
  const passages = findPassages(text);
  const around = passages.find(({ from, to }) => from <= selection.from && selection.to <= to);
  if (around) {
    const { from, to, inner, isBlock } = around;
    if (version !== null) {
      const at = text.indexOf('{', from) + 1;
      return { changes: [{ from: at, to: at + around.version.length, insert: version }] };
    }
    // The lines of the commands go too.
    const start = isBlock && text[inner.from] === '\n' ? inner.from + 1 : inner.from;
    const end = isBlock && text[to] === '\n' ? to + 1 : to;
    return {
      changes: [
        { from, to: start, insert: '' },
        { from: inner.to, to: end, insert: '' },
      ],
    };
  }
  if (version === null) return null;

  const frames = nodes.filter(({ kind }) => kind === 'frame');
  let from = Math.max(selection.from, bodyOf(text).from);
  let to = selection.to;
  for (const frame of frames) if (frame.from >= from && frame.from < to) to = frame.from;
  while (from < to && /\s/.test(text[from]!)) from++;
  while (to > from && /\s/.test(text[to - 1]!)) to--;
  if (from >= to) return null;

  // A part that is only half selected is taken as a whole, or its braces would not match.
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const node of nodes) {
      if (node.kind === 'frame' || node.to <= from || node.from >= to) continue;
      const isInside = from <= node.from && node.to <= to;
      const hasText = 'inner' in node && node.inner.from <= from && to <= node.inner.to;
      const isWithin =
        (node.kind === 'list' || node.kind === 'block') &&
        node.begin.to <= from &&
        to <= node.end.from;
      if (isInside || hasText || isWithin) continue;
      from = Math.min(from, node.from);
      to = Math.max(to, node.to);
      isGrowing = true;
    }
  }
  if (passages.some((passage) => passage.from < to && from < passage.to)) return null;

  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const lineEnd = text.indexOf('\n', to) === -1 ? text.length : text.indexOf('\n', to);
  const isWholeLines =
    text.slice(lineStart, from).trim() === '' && text.slice(to, lineEnd).trim() === '';
  const inside = nodes.filter((node) => from <= node.from && node.to <= to);
  const isBlock =
    isWholeLines || /\n\s*\n/.test(text.slice(from, to)) || inside.some((node) => isLarge(node));
  if (!isBlock) {
    // LaTeX cannot read \verb in the argument of a command.
    if (/\\verb(?![a-zA-Z])/.test(text.slice(from, to))) return null;
    return {
      changes: [
        { from, to: from, insert: `\\onlyin{${version}}{` },
        { from: to, to, insert: '}' },
      ],
    };
  }
  const isInHeading = nodes.some(
    (node) => node.kind === 'heading' && node.from < lineStart && lineEnd < node.to,
  );
  if (isInHeading) return null;
  const changes: TextChange[] = [
    { from: lineStart, to: lineStart, insert: `\\ifversion{${version}}\n` },
    { from: lineEnd, to: lineEnd, insert: '\n\\fi' },
  ];
  // Lines that the selection only touches belong to it, unless another passage is there.
  const isFree = !passages.some((passage) => passage.from < lineEnd && lineStart < passage.to);
  return isFree ? { changes } : null;
}

/** Counts how many passages are in each version. */
export function countPassages(texts: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { version } of texts.flatMap(findPassages)) {
    counts.set(version, (counts.get(version) ?? 0) + 1);
  }
  return counts;
}
