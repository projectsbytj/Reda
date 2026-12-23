/**
 * Inserts an image as a figure: where the LaTeX block goes and what it contains.
 *
 * Both views use this. It only calculates changes; the editor applies them, so undo works.
 */

import type { FrameNode, LatexNode, Range } from './scanLatex.ts';
import type { TextChange, TextEdit } from './visualEdits.ts';

/** Lines that start something new, so a paragraph before them ends there. */
const STARTS_SOMETHING =
  /^[ \t]*(?:$|\\(?:begin|end|part|chapter|(?:sub)*section|(?:sub)?paragraph|item)\b|\\\[)/;

/** The last position of the line around a position, before its line break. */
function lineEnd(text: string, position: number): number {
  const end = text.indexOf('\n', position);
  return end === -1 ? text.length : end;
}

/** Replaces comments with spaces, so that all positions stay the same. */
const withoutComments = (text: string) =>
  text.replace(/(?<!\\)%.*$/gm, (comment) => ' '.repeat(comment.length));

/**
 * Inserts a figure after the paragraph, list or other block with the cursor.
 *
 * It never goes inside them: LaTeX does not allow a figure in, for example, a heading or a
 * table, and the visual view could not draw it in the middle of a sentence.
 *
 * @param image Path of the image from the folder of the main document, with "/".
 * @returns The edit, with the cursor in the empty caption; null if the document has no
 *   \begin{document} yet, so that there is no place for a figure.
 */
export function insertFigure(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  image: string,
): TextEdit | null {
  const frames = nodes.filter((node): node is FrameNode => node.kind === 'frame');
  const start = frames.find(({ part }) => part === 'start');
  if (start && !/\\begin\s*\{document\}$/.test(text.slice(0, start.to))) return null;

  const at = placeAfterBlock(text, nodes, selection.to, {
    from: start?.to ?? 0,
    to: frames.find(({ part }) => part === 'end')?.from ?? text.length,
  });
  const name = image.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
  const beforeCaption = [
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics[width=0.8\\linewidth]{${image}}`,
    '  \\caption{',
  ].join('\n');
  const afterCaption = ['}', `  \\label{fig:${name}}`, '\\end{figure}'].join('\n');

  const lead = '\n'.repeat(missingBreaksBefore(text.slice(0, at)));
  const trail = '\n'.repeat(missingBreaksAfter(text.slice(at)));
  const changes: TextChange[] = [
    { from: at, to: at, insert: lead + beforeCaption + afterCaption + trail },
  ];
  let cursor = at + lead.length + beforeCaption.length;
  const graphicx = start && loadGraphicx(text.slice(0, start.to));
  if (graphicx) {
    changes.unshift(graphicx);
    cursor += graphicx.insert.length;
  }
  return { changes, cursor };
}

/** Finds the end of the paragraph or block at a position. */
function placeAfterBlock(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
  body: Range,
): number {
  let at = Math.min(Math.max(position, body.from), body.to);
  for (;;) {
    // Nodes are sorted by their start, so the first one found is the outermost.
    const around = nodes.find((node) => node.kind !== 'frame' && node.from < at && at < node.to);
    const end = around?.to ?? Math.min(lineEnd(text, at), body.to);
    if (end > at) {
      at = end;
      continue;
    }
    if (at + 1 >= body.to) return at;
    const isBlankLine = text.slice(text.lastIndexOf('\n', at - 1) + 1, at).trim() === '';
    const nextEnd = lineEnd(text, at + 1);
    if (isBlankLine || STARTS_SOMETHING.test(text.slice(at + 1, nextEnd))) return at;
    at = Math.min(nextEnd, body.to);
  }
}

/** Counts the line breaks to add so that a blank line separates the figure from the text. */
function missingBreaksBefore(before: string): number {
  if (before.trim() === '') return 0;
  const breaks = /\s*$/.exec(before)![0].split('\n').length - 1;
  return Math.max(0, 2 - breaks);
}

function missingBreaksAfter(after: string): number {
  const breaks = /^\s*/.exec(after)![0].split('\n').length - 1;
  // At the end of the document, a line break is enough.
  const wanted = /^\s*(?:$|\\end\s*\{document\})/.test(after) ? 1 : 2;
  return Math.max(0, wanted - breaks);
}

/** Loads the package for images if the settings of the document do not have it yet. */
function loadGraphicx(settings: string): TextChange | null {
  const code = withoutComments(settings);
  if (/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{[^}]*\bgraphicx\b[^}]*\}/.test(code)) {
    return null;
  }
  const documentClass = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^}]*\}/.exec(code);
  if (!documentClass) return null;
  // Directly after \documentclass is always allowed. A comment there stays on its line.
  const classEnd = documentClass.index + documentClass[0].length;
  const end = lineEnd(code, classEnd);
  const isAlone = code.slice(classEnd, end).trim() === '';
  const at = isAlone ? end : classEnd;
  return { from: at, to: at, insert: `\n\\usepackage{graphicx}${isAlone ? '' : '\n'}` };
}
