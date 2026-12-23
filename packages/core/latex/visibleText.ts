/**
 * Reads the text of a document without its commands, to count words and to show titles.
 */

import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';

/** A word, also with an apostrophe or a hyphen in it, or a number. */
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’.,\-‑][\p{L}\p{N}\p{M}]+)*/gu;

/**
 * Returns the text that a reader sees as words. Equations, cells of tables, comments and
 * code are left out; captions and headings are part of it.
 *
 * @param range Only this part of the text.
 */
export function visibleText(
  text: string,
  nodes: readonly LatexNode[] = scanLatex(text),
  range: Range = { from: 0, to: text.length },
): string {
  const replaced: (Range & { insert: string })[] = [];
  const replace = (from: number, to: number, insert: string) => {
    if (from < to) replaced.push({ from, to, insert });
  };
  for (const node of nodes) {
    const { from, to } = node;
    switch (node.kind) {
      case 'symbol':
        replace(from, to, node.text === '↵' ? ' ' : node.text);
        break;
      case 'style':
      case 'heading': {
        // Bold letters can be in the middle of a word.
        const edge = node.kind === 'heading' ? '\n' : '';
        replace(from, node.inner.from, edge);
        replace(node.inner.to, to, edge);
        break;
      }
      case 'list':
        replace(node.begin.from, node.begin.to, '\n');
        for (const { marker } of node.items) replace(marker.from, marker.to, '\n');
        replace(node.end.from, node.end.to, '\n');
        break;
      case 'block':
        replace(node.begin.from, node.begin.to, '\n');
        replace(node.end.from, node.end.to, '\n');
        break;
      case 'figure':
      case 'table':
        replace(from, node.caption?.from ?? to, '\n');
        if (node.caption) replace(node.caption.to, to, '\n');
        break;
      default:
        replace(from, to, node.kind === 'comment' ? '' : ' ');
    }
  }
  replaced.sort((a, b) => a.from - b.from);
  let result = '';
  let at = range.from;
  for (const { from, to, insert } of replaced) {
    if (to <= at) continue;
    if (from >= range.to) break;
    result += text.slice(at, Math.max(at, from)) + insert;
    at = Math.max(at, to);
  }
  return result + text.slice(at, Math.max(at, range.to));
}

/** Counts the words that visibleText returns. */
export function countWords(text: string, range?: Range): number {
  return visibleText(text, scanLatex(text), range).match(WORD)?.length ?? 0;
}
