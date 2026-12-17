/**
 * Connects the equations of a document with the visual equation editor, MathLive.
 *
 * MathLive writes the whole formula again after an edit, with its own spacing and some
 * commands that LaTeX does not have. This file repairs that, so that only the edited part
 * of the source changes.
 */

import type { MathNode, Range } from './scanLatex.ts';

/** Stands for "no formula yet". Truly empty math can be an error in LaTeX. */
export const EMPTY_FORMULA = '{}';

/** How the visual view should treat one formula. */
export interface Formula {
  /** LaTeX to draw. */
  latex: string;
  /** Part of the document that the equation editor may replace, or null for code only. */
  editable: Range | null;
}

/** Environments with several lines, which the equation editor needs to see. */
const MULTI_LINE = /^(?:align|gather|flalign|multline)\*?$/;
/** Parts that the equation editor would lose or cannot show. */
const NOT_VISUAL = /\\(?:label|tag|intertext|shortintertext|qedhere)\b|(?<!\\)%/;
/**
 * Commands that put HTML into the page or load something. Documents can come from other
 * people, so these are never drawn. MathLive had security problems with several of them.
 */
const UNSAFE = /\\(?:html\w*|cssId|class|href|url|enclose|includegraphics)(?![a-zA-Z])/;

/** True when a formula may be drawn. */
export function isSafeFormula(latex: string): boolean {
  return !UNSAFE.test(latex);
}

/** Decides what to draw for a formula, and which part of it can be edited visually. */
export function describeFormula(text: string, node: MathNode): Formula {
  // A label before or after the formula stays in the file, untouched.
  const body = text.slice(node.body.from, node.body.to);
  const before = /^(?:\s|\\label\s*\{[^{}]*\})*/.exec(body)![0].length;
  const after = before === body.length ? 0 : /(?:\s|\\label\s*\{[^{}]*\})*$/.exec(body)![0].length;
  const range = { from: node.body.from + before, to: node.body.to - after };
  const formula = text.slice(range.from, range.to);

  const isMultiLine = MULTI_LINE.test(node.environment ?? '');
  const wrap = (latex: string) =>
    isMultiLine ? `\\begin{${wrapper(node)}}${latex}\\end{${wrapper(node)}}` : latex;
  const isVisual =
    range.from < range.to &&
    !NOT_VISUAL.test(formula) &&
    !/^(?:eqnarray|alignat)/.test(node.environment ?? '');
  return {
    latex:
      formula === EMPTY_FORMULA
        ? ''
        : wrap(
            formula
              .replace(/\\(?:label|tag\*?)\s*\{[^{}]*\}/g, '')
              .replace(/\\(?:nonumber|notag)\b/g, ''),
          ),
    editable: isVisual && !/\\(?:nonumber|notag)\b/.test(formula) ? range : null,
  };
}

/** The unnumbered environment that draws the same thing. */
function wrapper(node: MathNode): string {
  const name = (node.environment ?? '').replace('*', '');
  return name === 'flalign' ? 'align*' : name === 'multline' ? 'gather*' : `${name}*`;
}

/** Removes the environment that describeFormula put around a formula with several lines. */
export function unwrapFormula(latex: string): string {
  const match = /^\s*\\begin\{(align\*|gather\*)\}([\s\S]*)\\end\{\1\}\s*$/.exec(latex);
  return match ? match[2]! : latex;
}

/** MathLive's own commands, with the LaTeX they stand for. */
const REPLACEMENTS: [RegExp, string][] = [
  [/\\(?:differentialD|capitalDifferentialD)(?![a-zA-Z])\s*/g, 'd'],
  [/\\exponentialE(?![a-zA-Z])\s*/g, 'e'],
  [/\\imaginaryI(?![a-zA-Z])\s*/g, 'i'],
  [/\\imaginaryJ(?![a-zA-Z])\s*/g, 'j'],
  // \bm needs an extra package; \boldsymbol is part of amsmath.
  [/\\bm(?![a-zA-Z])/g, '\\boldsymbol'],
  // An empty box that the user has not filled in yet.
  [/\\placeholder(?:\[[^\]]*\])?\{[^{}]*\}/g, '{}'],
];

/** Replaces commands that only MathLive knows. */
export function toStandardLatex(latex: string): string {
  let result = latex;
  for (const [pattern, replacement] of REPLACEMENTS) {
    result = result.replace(pattern, (match: string) =>
      // "\differentialD x" has a space that only ends the command.
      match.startsWith('\\capital') ? 'D' : replacement,
    );
  }
  return result.replace(/\{\{\}\}/g, '{}');
}

/**
 * Puts an edit into the original source.
 *
 * @param original The source before the edit.
 * @param before What MathLive returned for it before the edit.
 * @param after What MathLive returns now.
 * @returns The source with only the edited part changed, if that can be determined.
 */
export function mergeFormula(original: string, before: string, after: string): string {
  if (before === after) return original;
  const source = tokens(original);
  const old = tokens(before);
  const edited = tokens(after);
  const isSame =
    source.length === old.length && source.every(({ text }, index) => text === old[index]!.text);
  // MathLive also changed the notation, so its version is the only reliable one.
  if (!isSame) return after;

  let start = 0;
  while (start < old.length && start < edited.length && old[start]!.text === edited[start]!.text) {
    start++;
  }
  let oldEnd = old.length;
  let newEnd = edited.length;
  while (oldEnd > start && newEnd > start && old[oldEnd - 1]!.text === edited[newEnd - 1]!.text) {
    oldEnd--;
    newEnd--;
  }
  const head = original.slice(0, start === 0 ? 0 : source[start - 1]!.to);
  const tail = original.slice(oldEnd === source.length ? original.length : source[oldEnd]!.from);
  const middle = start === newEnd ? '' : after.slice(edited[start]!.from, edited[newEnd - 1]!.to);

  // Keep the spaces that were around the edited part.
  const spaceBefore = start < source.length ? gap(original, source, start) : '';
  const spaceAfter = oldEnd > start && oldEnd < source.length ? gap(original, source, oldEnd) : '';
  const left = join(head, spaceBefore, middle);
  return middle === '' ? join(head, spaceBefore || spaceAfter, tail) : join(left, spaceAfter, tail);
}

/** The white space before a token. */
function gap(text: string, list: Token[], index: number): string {
  return text.slice(index === 0 ? 0 : list[index - 1]!.to, list[index]!.from);
}

/** Joins two parts, with a space where a command would otherwise swallow a letter. */
function join(left: string, space: string, right: string): string {
  const needsSpace = space === '' && /\\[a-zA-Z]+$/.test(left) && /^[a-zA-Z]/.test(right);
  return left + (needsSpace ? ' ' : space) + right;
}

interface Token extends Range {
  text: string;
}

/** Splits a formula into commands and characters, without the spaces between them. */
function tokens(latex: string): Token[] {
  return [...latex.matchAll(/\\[a-zA-Z]+\*?|\\[\s\S]|\S/g)].map((match) => ({
    text: match[0],
    from: match.index,
    to: match.index + match[0].length,
  }));
}

/** A command that the document defines itself. */
export interface Macro {
  def: string;
  args: number;
}

/** Finds simple \newcommand definitions, so formulas that use them can be drawn. */
export function findMacros(text: string): Record<string, Macro> {
  const macros: Record<string, Macro> = {};
  const definition =
    /^[^%\n]*?\\(?:re)?newcommand\*?\s*\{?\\([a-zA-Z]+)\}?(?:\[(\d)\])?\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/gm;
  for (const match of text.matchAll(definition)) {
    const def = match[3]!;
    if (isSafeFormula(def)) macros[match[1]!] = { def, args: Number(match[2] ?? 0) };
  }
  const operator = /^[^%\n]*?\\DeclareMathOperator\*?\s*\{\\([a-zA-Z]+)\}\{([^{}]*)\}/gm;
  for (const match of text.matchAll(operator)) {
    macros[match[1]!] = { def: `\\operatorname{${match[2]!}}`, args: 0 };
  }
  return macros;
}
