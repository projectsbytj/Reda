/**
 * Writes references into a document, and finds what the user searches in lists of targets
 * and sources. Both views use this.
 */

import type { BibliographyEntry } from '../project/documentInfo.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import { targetName, targetTitle, type PlacedTarget, type Target } from './targets.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/** The usual start of a label for each kind. */
const PREFIX: Record<Target['kind'], string> = {
  heading: 'sec',
  figure: 'fig',
  part: 'fig',
  table: 'tab',
  listing: 'lst',
  equation: 'eq',
  item: 'item',
};

/** A word before a reference that already says what it is, also shortened as in "Figs." */
const NAMED =
  /(?:^|[^\p{L}])(?:fig(?:ure)?s?|tab(?:le)?s?|eq(?:uatio)?n?s?|sect?(?:ion)?s?|ch(?:ap(?:ter)?)?s?|listings?|items?|parts?|steps?|and|to|or)\.?$/iu;

/** Makes a label for a target that has none, such as "fig:bent-beam". */
export function newLabel(target: Target, isUsed: (label: string) => boolean): string {
  const title =
    target.kind === 'equation' || !target.title ? '' : targetTitle(target).toLowerCase();
  const slug = title
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .slice(0, 4)
    .join('-');
  // A part without words in its caption is named after its figure, as in "fig:beam-a".
  const { letter, figureLabel } = target.part ?? {};
  if (letter && !slug) {
    const name = `${figureLabel ?? 'fig:part'}-${letter}`;
    if (!isUsed(name)) return name;
  }
  const base = `${PREFIX[target.kind]}:${slug}`;
  if (slug && !isUsed(base)) return base;
  let number = slug ? 2 : 1;
  const name = () => `${base}${slug ? '-' : ''}${number}`;
  while (isUsed(name())) number++;
  return name();
}

/**
 * Inserts a reference with the word for its target, such as "Figure~\ref{fig:beam}".
 *
 * @param place Text to replace, or the position of the cursor.
 * @param target Without a label it gets one, so it must be in this text then.
 * @param isUsed Tells which labels the other files of the document have.
 * @param hasEqref Whether the document can use \eqref, which needs the package amsmath.
 */
export function insertReference(
  text: string,
  place: Range,
  target: Target,
  isUsed: (label: string) => boolean,
  hasEqref: boolean,
): TextEdit {
  const label = target.labels[0] ?? newLabel(target, isUsed);
  const isEquation = target.kind === 'equation';
  const reference = !isEquation
    ? `\\ref{${label}}`
    : hasEqref
      ? `\\eqref{${label}}`
      : `(\\ref{${label}})`;

  let { from } = place;
  let before = text.slice(text.lastIndexOf('\n', from - 1) + 1, from);
  const space = /[ ~]*$/.exec(before)![0];
  before = before.slice(0, before.length - space.length);
  let insert: string;
  if (NAMED.test(before)) {
    // The number may not go to the next line without its word.
    from -= space.length;
    insert = `~${reference}`;
  } else {
    const needsSpace = space === '' && /[\p{L}\p{N}.,;:)]$/u.test(before);
    insert = `${needsSpace ? ' ' : ''}${targetName(target)}~${reference}`;
  }
  if (/^[\p{L}\p{N}]/u.test(text.slice(place.to))) insert += ' ';
  const changes: TextChange[] = [{ from, to: place.to, insert }];
  let cursor = from + insert.length;
  const added = addLabel(target, label);
  if (added) {
    changes.push(added);
    if (added.from <= from) cursor += added.insert.length;
  }
  changes.sort((a, b) => a.from - b.from);
  return { changes, cursor };
}

/** The change that gives a target its label, or null if it has one. */
export function addLabel(target: Target, label: string): TextChange | null {
  if (target.labels.length > 0) return null;
  if (target.isLabelOption) {
    return { from: target.labelAt, to: target.labelAt, insert: `, label=${label}` };
  }
  return { from: target.labelAt, to: target.labelAt, insert: `\\label{${label}}` };
}

/** A command that shows the number of a label. */
export interface ReferenceCode {
  /** The command without its backslash, such as "ref". */
  command: string;
  labels: string[];
  /** Where the labels are. */
  argument: Range;
}

/** Lets a reference point to something else. The words around it stay as they are. */
export function changeReference(
  { argument }: ReferenceCode,
  target: Target,
  isUsed: (label: string) => boolean,
): TextEdit {
  const label = target.labels[0] ?? newLabel(target, isUsed);
  const added = addLabel(target, label);
  const changes = [{ ...argument, insert: label }, ...(added ? [added] : [])];
  return { changes: changes.sort((a, b) => a.from - b.from) };
}

/** Reads a part of the text if it is a reference. */
export function readReference(text: string, node: LatexNode): ReferenceCode | null {
  if (node.kind !== 'chip') return null;
  const match = /^\\((?:eq|auto|page|name|c|C|v)?ref\*?)\s*\{([^{}]*)\}$/.exec(
    text.slice(node.from, node.to),
  );
  if (!match) return null;
  const argument = { from: node.to - 1 - match[2]!.length, to: node.to - 1 };
  const labels = match[2]!.split(',').map((label) => label.trim());
  return { command: match[1]!.replace('*', ''), labels, argument };
}

/** Reads the keys of a part of the text if it is a citation. */
export function readCitation(text: string, node: LatexNode): string[] | null {
  if (node.kind !== 'chip') return null;
  const code = text.slice(node.from, node.to);
  const keys = /^\\[a-zA-Z]*cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}$/.exec(code)?.[1];
  return keys === undefined ? null : keys.split(',').map((key) => key.trim());
}

/** Finds entries that have all the words of a search, the ones that start with it first. */
function search<T>(entries: readonly T[], query: string, textOf: (entry: T) => string): T[] {
  const simple = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = simple(query).split(/\s+/).filter(Boolean);
  const found = entries.flatMap((entry) => {
    const text = simple(textOf(entry));
    return words.every((word) => text.includes(word)) ? [{ entry, text }] : [];
  });
  const start = simple(query).trim();
  const rank = ({ text }: { text: string }) => (text.startsWith(start) ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b)).map(({ entry }) => entry);
}

/** "Figure 2" or, without a known number, "Figure". */
export function targetLabel(target: PlacedTarget): string {
  return target.number ? `${targetName(target)} ${target.number}` : targetName(target);
}

/** Searches targets by their name, number, caption or label. */
export const searchTargets = (targets: readonly PlacedTarget[], query: string) =>
  search(
    targets,
    query,
    (target) => `${targetLabel(target)} ${targetTitle(target)} ${target.labels.join(' ')}`,
  );

/** Searches sources by author, title, year or key. */
export const searchSources = (sources: readonly BibliographyEntry[], query: string) =>
  search(sources, query, ({ key, author, title, year }) => `${author} ${title} ${year} ${key}`);

/** Lists what a new reference can point to from a file. Others need a label first. */
export const referenceTargets = (targets: readonly PlacedTarget[], openFile: string) =>
  targets.filter(
    ({ labels, file, isNumbered, kind, title }) =>
      isNumbered && (labels.length > 0 || (file === openFile && (kind !== 'equation' || title))),
  );
