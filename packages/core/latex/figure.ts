/**
 * Inserts an image as a figure. Both views use this.
 */

import { insertFloat } from './insertFloat.ts';
import type { LatexNode, Range } from './scanLatex.ts';
import type { TextEdit } from './visualEdits.ts';

/**
 * Inserts a figure near the cursor; see insertFloat.
 *
 * @param image Path of the image from the folder of the main document, with "/".
 */
export function insertFigure(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  image: string,
): TextEdit | null {
  const name = image.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
  return insertFloat(text, nodes, selection, {
    beforeCaption: [
      '\\begin{figure}[htbp]',
      '  \\centering',
      `  \\includegraphics[width=0.8\\linewidth]{${image}}`,
      '  \\caption{',
    ].join('\n'),
    afterCaption: ['}', `  \\label{fig:${name}}`, '\\end{figure}'].join('\n'),
    package: 'graphicx',
  });
}
