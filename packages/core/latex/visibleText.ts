/**
 * Reads the text of a document without its commands, to count words and to show titles.
 */

import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';

/** A word, also with an apostrophe or a hyphen in it, or a number. */
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’.,\-‑][\p{L}\p{N}\p{M}]+)*/gu;

interface Replacement extends Range {
  insert: string;
}

/** Lists the code in a text, with what a reader sees instead. */
function hiddenCode(text: string, nodes: readonly LatexNode[]): Replacement[] {
  const replaced: Replacement[] = [];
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
      case 'listing': {
        const captions = node.kind === 'figure' ? node.parts.map(({ caption }) => caption) : [];
        let at = from;
        for (const caption of [...captions, node.caption].sort(
          (a, b) => (a?.from ?? 0) - (b?.from ?? 0),
        )) {
          if (!caption) continue;
          replace(at, caption.from, '\n');
          at = caption.to;
          // The contents of the captions of parts are not nodes of the text.
          if (caption === node.caption) continue;
          const code = text.slice(caption.from, caption.to);
          for (const inner of hiddenCode(code, scanLatex(code))) {
            replace(caption.from + inner.from, caption.from + inner.to, inner.insert);
          }
        }
        replace(at, to, '\n');
        break;
      }
      default:
        replace(from, to, node.kind === 'comment' ? '' : ' ');
    }
  }
  return replaced.sort((a, b) => a.from - b.from);
}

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
  let result = '';
  let at = range.from;
  for (const { from, to, insert } of hiddenCode(text, nodes)) {
    if (to <= at) continue;
    if (from >= range.to) break;
    result += text.slice(at, Math.max(at, from)) + insert;
    at = Math.max(at, to);
  }
  return result + text.slice(at, Math.max(at, range.to));
}

/** Replaces all code with a character that is in no word, so that every position stays. */
export function maskCode(text: string, nodes: readonly LatexNode[] = scanLatex(text)): string {
  let result = '';
  for (const { from, to } of hiddenCode(text, nodes)) {
    if (to <= result.length) continue;
    const start = Math.max(from, result.length);
    result += text.slice(result.length, start) + '\0'.repeat(to - start);
  }
  return result + text.slice(result.length);
}

/** Counts the words that visibleText returns. */
export function countWords(text: string, range?: Range): number {
  return visibleText(text, scanLatex(text), range).match(WORD)?.length ?? 0;
}
