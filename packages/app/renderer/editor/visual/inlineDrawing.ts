/**
 * Draws a short piece of LaTeX, such as a table cell or a caption, outside the editor's text.
 */

import {
  describeFormula,
  readQuantity,
  scanLatex,
  type LatexNode,
  type Macro,
  type UnitSettings,
  type WrittenQuantity,
} from '@reda/core/browser';
import { drawFormula } from './mathRendering.ts';

/** The style of a number with a unit. siunitx does not make it bold in bold text. */
export const quantityClass = ({ followsWeight }: WrittenQuantity): string =>
  followsWeight ? 'v-quantity' : 'v-quantity v-quantity-normal';

/** Turns code into elements that look like the visual view. Unknown code stays visible. */
export function drawInline(
  code: string,
  macros: Record<string, Macro>,
  units: UnitSettings,
): DocumentFragment {
  const nodes = scanLatex(code);

  const drawRange = (from: number, to: number, parent: Node) => {
    let at = from;
    for (const node of nodes) {
      // Nodes inside another one were drawn together with it.
      if (node.from < at || node.to > to) continue;
      parent.appendChild(document.createTextNode(code.slice(at, node.from)));
      parent.appendChild(drawNode(node));
      at = node.to;
    }
    parent.appendChild(document.createTextNode(code.slice(at, to)));
  };

  const drawNode = (node: LatexNode): Node => {
    const element = document.createElement('span');
    if (node.kind === 'symbol') {
      return document.createTextNode(node.text === '↵' ? '\n' : node.text);
    }
    if (node.kind === 'style') {
      element.className = `v-${node.style}`;
      drawRange(node.inner.from, node.inner.to, element);
      return element;
    }
    if (node.kind === 'math') {
      const { latex } = describeFormula(code, node);
      const html = drawFormula(latex, false, macros);
      if (html) {
        element.innerHTML = html;
        return element;
      }
    }
    if (node.kind === 'comment') return document.createTextNode('');
    const quantity = readQuantity(code, node, units);
    if (quantity) {
      element.className = quantityClass(quantity);
      element.textContent = quantity.shown;
      return element;
    }
    // A value of the report, which is known as a macro.
    const command = /^\\([a-zA-Z]+)\s*(?:\{\})?$/.exec(code.slice(node.from, node.to))?.[1];
    const drawn =
      command && macros[command]?.args === 0 && drawFormula(`\\${command}`, false, macros);
    if (node.kind === 'chip' && drawn) {
      element.innerHTML = drawn;
      return element;
    }
    element.className = node.kind === 'chip' ? `v-chip v-chip-${node.tone}` : 'v-chip v-chip-code';
    element.textContent = node.kind === 'chip' ? node.label : code.slice(node.from, node.to);
    return element;
  };

  const result = document.createDocumentFragment();
  drawRange(0, code.length, result);
  return result;
}
