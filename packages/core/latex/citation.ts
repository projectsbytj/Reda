/**
 * Writes a citation into a document. Both views use this.
 */

import type { Bibliography } from '../citation/addedCitation.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import { isFigureCode, type TextChange, type TextEdit } from './visualEdits.ts';

const CITE = /^\\[a-zA-Z]*cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}$/;

/** What is around a position, as far as citations are concerned. */
export function citationPlace(
  text: string,
  nodes: readonly LatexNode[],
  position: number,
): 'text' | 'cite' | 'code' {
  if (
    nodes.some(
      (node) => (node.kind === 'figure' || node.kind === 'listing') && isFigureCode(node, position),
    )
  )
    return 'code';
  const around = nodes.find(
    ({ kind, from, to }) =>
      (kind === 'chip' || kind === 'math' || kind === 'comment' || kind === 'frame') &&
      from < position &&
      // The end of a comment still belongs to it.
      (kind === 'comment' ? position <= to : position < to),
  );
  if (!around) return 'text';
  const code = text.slice(around.from, around.to);
  const keys = around.kind === 'chip' ? CITE.exec(code) : null;
  return keys && position >= around.to - 1 - keys[1]!.length ? 'cite' : 'code';
}

/** Lines that show the list of references. */
export function bibliographyCode({ name, style }: Bibliography): string {
  return `${style ? `\\bibliographystyle{${style}}\n` : ''}\\bibliography{${name}}`;
}

/**
 * Replaces a DOI in the text with a citation.
 *
 * @param doi Where the DOI is.
 * @param bibliography Added to the end of the document, if given.
 * @param cursor The cursor now; it can be somewhere else than at the DOI.
 */
export function insertCitation(
  text: string,
  nodes: readonly LatexNode[],
  doi: Range,
  key: string,
  bibliography: Bibliography | null,
  cursor: number,
): TextEdit {
  let insert = `\\cite{${key}}`;
  if (citationPlace(text, nodes, doi.from) === 'cite') {
    // Several keys are separated by commas.
    const before = /\{([^{}]*)$/.exec(text.slice(0, doi.from))?.[1] ?? '';
    const after = /^[^{}]*/.exec(text.slice(doi.to))![0];
    insert = `${/[^\s,]\s*$/.test(before) ? ',' : ''}${key}${/^\s*[^\s,]/.test(after) ? ',' : ''}`;
  }
  const changes: TextChange[] = [{ ...doi, insert }];
  const end = nodes.find((node) => node.kind === 'frame' && node.part === 'end');
  if (bibliography && end && end.from >= doi.to) {
    const before = text.slice(0, end.from);
    const breaks = '\n'.repeat(Math.max(0, 2 - /\s*$/.exec(before)![0].split('\n').length + 1));
    changes.push({
      from: end.from,
      to: end.from,
      insert: `${breaks}${bibliographyCode(bibliography)}\n`,
    });
  }
  const shift = insert.length - (doi.to - doi.from);
  return {
    changes,
    cursor:
      cursor < doi.from ? cursor : cursor <= doi.to ? doi.from + insert.length : cursor + shift,
  };
}
