/**
 * Shows references and citations as in the PDF, and explains them, and values, when the mouse
 * is on them.
 */

import { hoverTooltip, type EditorView } from '@codemirror/view';
import {
  readCitation,
  readReference,
  readValueUse,
  showQuantity,
  targetLabel,
  targetName,
  targetTitle,
  type LatexNode,
  type Macro,
  type PlacedTarget,
} from '@reda/core/browser';
import { factsOf, type DocumentFacts } from '../documentFacts.ts';
import { documentHost } from './documentHost.ts';
import { drawInline } from './inlineDrawing.ts';
import { drawFormula } from './mathRendering.ts';

/** How a reference looks. */
export interface ShownReference {
  text: string;
  /** False when it points to nothing, which the PDF shows as "??". */
  isKnown: boolean;
}

/** Returns what the PDF shows for a part of the text; null if it is not known. */
export function showReference(
  text: string,
  node: LatexNode,
  facts: DocumentFacts,
): ShownReference | null {
  const reference = readReference(text, node);
  if (reference) {
    const { command, labels } = reference;
    const shown: string[] = [];
    for (const label of labels) {
      const target = facts.byLabel.get(label);
      const number = target?.number ?? facts.labels[label];
      if (!target && number === undefined) {
        return facts.isComplete ? { text: `${label}?`, isKnown: false } : null;
      }
      if (!number || /^(?:page|name|v)/.test(command)) return null;
      const isEquation = target?.kind === 'equation';
      shown.push(
        command === 'eqref' || (isEquation && /^c/i.test(command)) ? `(${number})` : number,
      );
    }
    const target = facts.byLabel.get(labels[0]!);
    const hasName = command === 'autoref' || command === 'cref' || command === 'Cref';
    const name = hasName && target ? targetName(target) : '';
    const word = command === 'cref' ? name.toLowerCase() : name;
    return { text: `${word}${word && '\u00a0'}${shown.join(', ')}`, isKnown: true };
  }

  const keys = readCitation(text, node);
  const code = text.slice(node.from, node.to);
  if (!keys || code.startsWith('\\nocite')) return null;
  const missing = keys.find(
    (key) => !facts.citations[key] && !facts.bibliography.some((entry) => entry.key === key),
  );
  if (missing !== undefined && facts.isComplete && facts.bibliography.length > 0) {
    return { text: `[${missing}?]`, isKnown: false };
  }
  const values = keys.map((key) => facts.citations[key]);
  if (!values.every((value) => value !== undefined)) return null;
  const hasNames = values.some((value) => value.includes(','));
  const note = /\[([^\]]*)\]\s*\{/.exec(code)?.[1];
  if (hasNames && /^\\citet\b/.test(code) && !note) {
    return { text: values.join('; ').replace(/, (\d{4}\w?)/g, ' ($1)'), isKnown: true };
  }
  const list = values.join(hasNames ? '; ' : ', ');
  return { text: `[${list}${note ? `, ${note}` : ''}]`, isKnown: true };
}

/** The target of a reference. */
export function targetOf(
  text: string,
  node: LatexNode,
  facts: DocumentFacts,
): PlacedTarget | undefined {
  const reference = readReference(text, node);
  return reference?.labels.map((label) => facts.byLabel.get(label)).find(Boolean);
}

interface Drawn {
  nodes: LatexNode[];
  macros: Record<string, Macro>;
}

/**
 * Creates the box that appears next to a reference.
 *
 * @param drawnOf Returns the parts of the text on screen.
 * @param showCode Shows a part as code.
 */
export function referenceTips(
  drawnOf: (view: EditorView) => Drawn,
  showCode: (view: EditorView, node: LatexNode) => void,
) {
  return hoverTooltip(
    (view, position) => {
      const { nodes, macros } = drawnOf(view);
      const text = view.state.doc.toString();
      const node = nodes.find(
        (part) => part.kind === 'chip' && part.from <= position && position < part.to,
      );
      if (!node) return null;
      const value = readValueUse(text, node, factsOf(view.state, nodes).values);
      if (value) {
        const { command, name } = value;
        const create = () => {
          const tip = createTip();
          addLine(tip, name).className = 'reference-name';
          addLine(tip, showQuantity(value));
          addButtons(tip, [
            button('Change', () => view.state.facet(documentHost)?.openValue(command)),
            button('Edit code', () => showCode(view, node)),
          ]);
          return { dom: tip };
        };
        return { pos: node.from, end: node.to, above: true, create };
      }
      const reference = readReference(text, node);
      const keys = reference ? null : readCitation(text, node);
      if (!reference && !keys) return null;
      return {
        pos: node.from,
        end: node.to,
        above: true,
        create: () => ({
          dom: reference
            ? drawReferenceTip(view, node, reference.labels, macros)
            : drawCitationTip(view, node, keys!),
        }),
      };
    },
    { hideOnChange: true },
  );

  function drawReferenceTip(
    view: EditorView,
    node: LatexNode,
    labels: string[],
    macros: Record<string, Macro>,
  ): HTMLElement {
    const facts = factsOf(view.state, drawnOf(view).nodes);
    const tip = createTip();
    for (const label of labels) {
      const target = facts.byLabel.get(label);
      if (!target) {
        const isElsewhere = label in facts.labels;
        addLine(tip, isElsewhere ? label : `Nothing has the label ${label}.`);
        continue;
      }
      const line = addLine(tip, targetLabel(target));
      line.className = 'reference-name';
      const html = target.kind === 'equation' ? drawFormula(target.title, true, macros) : null;
      const contents = addLine(tip, '');
      if (html) contents.innerHTML = html;
      else if (target.kind === 'equation') contents.textContent = targetTitle(target);
      else contents.append(drawInline(target.title, macros, facts.units));
    }
    const host = view.state.facet(documentHost);
    const target = targetOf(view.state.doc.toString(), node, facts);
    addButtons(tip, [
      ...(target ? [button('Go there', () => host?.goToTarget(target))] : []),
      button('Change', () => host?.changeReference(node)),
      button('Edit code', () => showCode(view, node)),
    ]);
    return tip;
  }

  function drawCitationTip(view: EditorView, node: LatexNode, keys: string[]): HTMLElement {
    const { bibliography } = factsOf(view.state, drawnOf(view).nodes);
    const tip = createTip();
    for (const key of keys) {
      const source = bibliography.find((entry) => entry.key === key);
      if (!source) addLine(tip, `The list of references has no source ${key}.`);
      else {
        addLine(tip, source.title || key).className = 'reference-name';
        const details = [source.author, source.year].filter(Boolean).join(', ');
        if (details) addLine(tip, details);
      }
    }
    addButtons(tip, [
      button('Add source', () => view.state.facet(documentHost)?.addSource(node)),
      button('Edit code', () => showCode(view, node)),
    ]);
    return tip;
  }
}

function createTip(): HTMLElement {
  const tip = document.createElement('div');
  tip.className = 'reference-tip';
  return tip;
}

function addLine(tip: HTMLElement, text: string): HTMLElement {
  const line = document.createElement('div');
  line.textContent = text;
  tip.append(line);
  return line;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', onClick);
  return element;
}

function addButtons(tip: HTMLElement, buttons: HTMLButtonElement[]): void {
  const row = document.createElement('div');
  row.className = 'reference-actions';
  row.append(...buttons);
  tip.append(row);
}
