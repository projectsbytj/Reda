/**
 * Decides how every part of the document looks in the visual view.
 *
 * The result is a list of CodeMirror decorations: hide this code, draw that instead. The
 * text of the document itself stays the same.
 */

import type { EditorState, Range as DecorationRange } from '@codemirror/state';
import { Decoration, type DecorationSet, type WidgetType } from '@codemirror/view';
import {
  readQuantity,
  readValueUse,
  showQuantity,
  cellCode,
  describeFormula,
  documentTitle,
  figureHeightLimit,
  figureImage,
  figureSize,
  firstLineNumber,
  listingFile,
  listingLines,
  listingOption,
  partRows,
  targetLabel,
  type FigureNode,
  type FloatNode,
  type ListingNode,
  type LatexNode,
  type ListNode,
  type Macro,
  type MathNode,
  type PlacedTarget,
  type Range,
  type TableNode,
} from '@reda/core/browser';
import type { DocumentFacts } from '../documentFacts.ts';
import { FigureWidget } from './figureWidget.ts';
import { quantityClass } from './inlineDrawing.ts';
import { ListingWidget } from './listingWidget.ts';
import { drawFormula } from './mathRendering.ts';
import { CAPTION_ROW } from './partsEditing.ts';
import { PartsWidget } from './partsWidget.ts';
import { showReference } from './references.ts';
import { TableWidget, type CellPlace } from './tableWidget.ts';
import { FormulaWidget, TextWidget } from './widgets.ts';

export interface Drawing {
  decorations: DecorationSet;
  /** Hidden code, which the cursor skips. */
  hidden: DecorationSet;
}

const HIDE = Decoration.replace({});
const HIDE_LINES = Decoration.replace({ block: true });
const SKIP = Decoration.mark({});

const CLASS_OF_BLOCK: Record<string, string> = {
  abstract: 'v-quote',
  center: 'v-center',
  flushright: 'v-right',
  quote: 'v-quote',
  quotation: 'v-quote',
};

/**
 * Draws a document.
 *
 * @param facts The numbers of headings, figures and equations.
 * @param open Code that the user opened, which is shown as it is.
 * @param picked Start of the figure, table or program code whose controls are open.
 * @param cell The open cell of that table, or the selected part of that figure.
 */
export function drawDocument(
  state: EditorState,
  nodes: readonly LatexNode[],
  macros: Record<string, Macro>,
  facts: DocumentFacts,
  open: Range | null,
  picked: number | null,
  cell: CellPlace | null,
): Drawing {
  const { doc } = state;
  const text = doc.toString();
  const decorations: DecorationRange<Decoration>[] = [];
  const hidden: DecorationRange<Decoration>[] = [];
  /** Lines whose indentation is already hidden or must stay visible. */
  const doneLines = new Set<number>();

  /** The numbered parts of this file by their start; an equation can have several numbers. */
  const numbered = new Map<number, PlacedTarget[]>();
  for (const target of facts.targets) {
    if (target.file !== facts.openFile || target.number === null) continue;
    numbered.set(target.from, [...(numbered.get(target.from) ?? []), target]);
  }

  /** Draws a number before a text that can be edited. */
  const drawNumber = (position: number, number: string, className: string) => {
    const widget = new TextWidget(`${number}\u2002`, `v-number ${className}`);
    decorations.push(Decoration.widget({ widget, side: -1 }).range(position));
  };

  const finishLines = ({ from, to }: Range) => {
    const last = doc.lineAt(to).number;
    // A part that starts in the middle of a line says nothing about the line's start.
    const first = doc.lineAt(from);
    const isAtStart = text.slice(first.from, from).trim() === '';
    for (let number = first.number + (isAtStart ? 0 : 1); number <= last; number++) {
      doneLines.add(number);
    }
  };

  const mark = (className: string, { from, to }: Range) => {
    if (from < to) decorations.push(Decoration.mark({ class: className }).range(from, to));
  };

  const styleLines = (className: string, { from, to }: Range, style = '') => {
    const attributes = { class: className, ...(style && { style }) };
    const last = doc.lineAt(to).number;
    for (let number = doc.lineAt(from).number; number <= last; number++) {
      decorations.push(Decoration.line({ attributes }).range(doc.line(number).from));
    }
  };

  /** Returns the complete lines of a range, or null if they contain something else too. */
  const wholeLines = ({ from, to }: Range): Range | null => {
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    const isAlone = !text.slice(first.from, from).trim() && !text.slice(to, last.to).trim();
    return isAlone ? { from: first.from, to: last.to } : null;
  };

  /**
   * Draws an element in place of code. An element on its own line becomes a block.
   *
   * @param canBeBlock False for a part of the text, such as a formula in a sentence. LaTeX
   *   prints it as text, also when it has a line of its own in the code.
   */
  const replace = (
    range: Range,
    widget: (block: boolean) => TextWidget | FormulaWidget,
    canBeBlock = true,
  ) => {
    const lines = canBeBlock ? wholeLines(range) : null;
    const { from, to } = lines ?? range;
    finishLines({ from, to });
    hidden.push(SKIP.range(from, to));
    const block = lines !== null;
    decorations.push(Decoration.replace({ widget: widget(block), block }).range(from, to));
  };

  /** Draws an element within the text, also when it is alone on its line. */
  const replaceInline = ({ from, to }: Range, widget: TextWidget) => {
    if (from === to) return;
    hidden.push(SKIP.range(from, to));
    decorations.push(Decoration.replace({ widget }).range(from, to));
  };

  const hide = ({ from, to }: Range) => {
    if (from === to) return;
    hidden.push(SKIP.range(from, to));
    // Lines that only contain hidden code disappear completely.
    const lineBreak = text.lastIndexOf('\n', to - 1);
    const code = { from, to: lineBreak > from ? lineBreak : to };
    const lines = wholeLines(code);
    if (lines) {
      finishLines(lines);
      decorations.push(HIDE_LINES.range(lines.from, lines.to));
    } else decorations.push(HIDE.range(from, to));
  };

  /** Hides complete lines, also the last one. */
  const hideLines = (range: Range) => {
    finishLines(range);
    hidden.push(SKIP.range(range.from, range.to));
    decorations.push(HIDE_LINES.range(doc.lineAt(range.from).from, doc.lineAt(range.to).to));
  };

  const drawList = (list: ListNode) => {
    const first = list.items[0]?.marker.from ?? list.begin.to;
    // Every level moves the text further to the right. Inner lists come later and win.
    styleLines('v-item', { from: first, to: list.end.from }, `padding-left:${list.depth * 1.7}em`);
    hide(list.begin);
    list.items.forEach(({ marker, label }, index) => {
      doneLines.add(doc.lineAt(marker.from).number);
      const className = label === null ? 'v-bullet' : 'v-term';
      replaceInline(marker, new TextWidget(label ?? bullet(nodes, list, index), className));
    });
    hide(list.end);
  };

  const drawMath = (node: MathNode) => {
    const { latex } = describeFormula(text, node);
    const html = latex && drawFormula(latex, node.display, macros);
    const code = text.slice(node.from, node.to).replace(/\s+/g, ' ');
    const numbers = (numbered.get(node.from) ?? []).map(({ number }) => `(${number})`);
    const number = numbers.length > 1 ? `${numbers[0]}–${numbers.at(-1)}` : (numbers[0] ?? '');
    replace(
      node,
      (block) =>
        html
          ? new FormulaWidget(html, node.display, block, number)
          : new TextWidget(latex ? code : 'New equation', 'v-open v-chip v-chip-code', block),
      node.display,
    );
  };

  let figuresWithParts = 0;
  const drawFigure = (node: FigureNode) => {
    if (node.parts.length > 0) {
      drawParts(node);
      return;
    }
    const widget = new FigureWidget({
      path: figureImage(text, node),
      size: figureSize(node),
      heightLimit: figureHeightLimit(node),
      isCentered: node.isCentered,
      isPicked: node.from === picked,
      hasCaption: node.caption !== null,
    });
    drawFloat(node, widget, node.image.from);
  };

  const drawParts = (node: FigureNode) => {
    const widget = new PartsWidget({
      index: figuresWithParts++,
      rows: partRows(text, node),
      parts: node.parts.map((part) => ({
        path: figureImage(text, part),
        size: figureSize(part),
        heightLimit: figureHeightLimit(part),
        share: part.share,
        position: part.position,
        isCentered: part.isCentered,
        caption: part.caption && text.slice(part.caption.from, part.caption.to),
        isCaptionAbove: part.caption !== null && part.caption.from < part.image.from,
        letter: facts.hasUsualLetters ? part.letter : null,
      })),
      isCentered: node.isCentered,
      hasCaption: node.caption !== null,
      picked:
        node.from === picked && cell
          ? { part: cell.column, isWriting: cell.row === CAPTION_ROW }
          : null,
      macros,
      units: facts.units,
      fonts: facts.fonts,
    });
    drawFloat(node, widget, node.parts[0]!.from);
  };

  let tables = 0;
  const drawTable = (node: TableNode) => {
    const { grid, caption } = node;
    const isPicked = node.from === picked;
    const widget = new TableWidget({
      index: tables++,
      columns: grid.columns.map((type) => ({
        align: type === 'r' ? 'right' : type === 'c' ? 'center' : 'left',
        isWide: type.length > 1,
      })),
      borders: grid.borders.map((border) => border.includes('|')),
      rows: grid.rows.map((_, row) =>
        grid.columns.map((_, column) => cellCode(text, grid, row, column)),
      ),
      lines: grid.rules.map((codes) =>
        codes.some((code) => /^\\(?:top|bottom)rule/.test(code))
          ? 'thick'
          : codes.some((code) => /^\\(?:midrule|hline)/.test(code))
            ? 'thin'
            : 'none',
      ),
      cell: isPicked ? cell : null,
      isPicked,
      isCentered: node.isCentered,
      isLong: node.isLong,
      hasCaption: caption !== null,
      macros,
      units: facts.units,
      fonts: facts.fonts,
    });
    drawFloat(node, widget, node.gridFrom);
  };

  let listings = 0;
  const drawListing = (node: ListingNode) => {
    const widget = new ListingWidget({
      index: listings++,
      path: listingFile(text, node),
      lines: listingLines(node),
      firstNumber: listingOption(node, 'numbers') === 'none' ? null : firstLineNumber(node),
      isPicked: node.from === picked,
      hasCaption: node.caption !== null,
    });
    drawFloat(node, widget, node.isBelow ? node.from : node.to);
  };

  /** Draws something with a caption. The caption stays text, and the code around it is hidden. */
  const drawFloat = (node: FloatNode, widget: WidgetType, widgetFrom: number) => {
    const { caption } = node;
    const from = doc.lineAt(node.from).from;
    const { to } = doc.lineAt(node.to);
    if (!caption) {
      finishLines({ from, to });
      hidden.push(SKIP.range(from, to));
      decorations.push(Decoration.replace({ widget, block: true }).range(from, to));
      return;
    }
    const first = doc.lineAt(caption.from);
    const last = doc.lineAt(caption.to);
    finishLines({ from, to: first.to });
    if (last.to < to) finishLines({ from: last.to + 1, to });
    for (const code of [
      { from, to: caption.from },
      { from: caption.to, to },
    ]) {
      hidden.push(SKIP.range(code.from, code.to));
      decorations.push(HIDE.range(code.from, code.to));
    }
    const isAbove = widgetFrom < caption.from;
    decorations.push(
      isAbove
        ? Decoration.widget({ widget, block: true, side: -1 }).range(from)
        : Decoration.widget({ widget, block: true, side: 1 }).range(to),
    );
    // Without its line breaks, the hidden code is on the same line as the caption.
    // The package listings centres its captions.
    const isCentered = node.kind === 'listing' || node.isCentered;
    const className = `v-figure-caption${isCentered ? ' v-center' : ''}`;
    decorations.push(Decoration.line({ class: className }).range(from));
    if (last.from > first.from) styleLines(className, { from: first.to + 1, to: last.from });
    const target = numbered.get(node.from)?.[0];
    if (target) drawNumber(caption.from, `${targetLabel(target)}:`, '');
    if (caption.from === caption.to) {
      const placeholder = new TextWidget('Write a caption', 'v-placeholder');
      decorations.push(Decoration.widget({ widget: placeholder, side: 1 }).range(caption.from));
    }
  };

  if (open) {
    mark('v-code', open);
    finishLines(open);
  }
  for (const node of nodes) {
    // A list around opened code is still drawn as a list.
    if (open && open.from <= node.from && node.to <= open.to) continue;
    switch (node.kind) {
      case 'comment':
        // A note is on a card instead; see noteCards.ts.
        if (node.isNote) hideLines(node);
        else mark('v-comment', node);
        break;
      case 'symbol':
        replaceInline(node, new TextWidget(node.text, node.text === '↵' ? 'v-break' : ''));
        break;
      case 'style':
      case 'heading': {
        const className =
          node.kind === 'style' ? `v-${node.style}` : `v-heading v-heading-${node.level}`;
        hide({ from: node.from, to: node.inner.from });
        const number = node.kind === 'heading' && numbered.get(node.from)?.[0]?.number;
        if (number) drawNumber(node.inner.from, number, className);
        mark(className, node.inner);
        hide({ from: node.inner.to, to: node.to });
        break;
      }
      case 'block':
        if (node.name === 'abstract') {
          replace(node.begin, (block) => new TextWidget('Abstract', 'v-caption', block));
        } else hide(node.begin);
        styleLines(CLASS_OF_BLOCK[node.name] ?? '', { from: node.begin.to, to: node.end.from });
        hide(node.end);
        break;
      case 'list':
        drawList(node);
        break;
      case 'figure':
        drawFigure(node);
        break;
      case 'table':
        drawTable(node);
        break;
      case 'listing':
        drawListing(node);
        break;
      case 'math':
        drawMath(node);
        break;
      case 'chip': {
        const value = readValueUse(text, node, facts.values);
        if (value) {
          replaceInline(node, new TextWidget(showQuantity(value), 'v-open v-value'));
          break;
        }
        const quantity = readQuantity(text, node, facts.units);
        if (quantity) {
          const className = quantityClass(quantity);
          const title = 'Click to change the number or the unit';
          replaceInline(node, new TextWidget(quantity.shown, `v-open ${className}`, false, title));
          break;
        }
        const shown = node.tone === 'reference' ? showReference(text, node, facts) : null;
        if (shown) {
          const tone = shown.isKnown ? 'v-reference' : 'v-reference v-unknown';
          replaceInline(node, new TextWidget(shown.text, `v-open ${tone}`));
          break;
        }
        const label =
          node.label === 'Title' ? `Title: ${documentTitle(text) ?? 'not set'}` : node.label;
        const className = `v-open v-chip v-chip-${node.tone}`;
        if (node.tone === 'code') {
          replace(node, (block) => new TextWidget(label, className, block));
        } else replaceInline(node, new TextWidget(label, className));
        break;
      }
      case 'frame': {
        const label = node.part === 'start' ? 'Document settings' : 'End of document';
        replace(node, (block) => new TextWidget(label, 'v-open v-chip v-chip-code', block));
        break;
      }
    }
  }

  // Spaces at the start of a line only make the code readable; LaTeX ignores them too.
  for (let number = 1; number <= doc.lines; number++) {
    if (doneLines.has(number)) continue;
    const line = doc.line(number);
    const indent = /^[ \t]+(?=\S)/.exec(line.text)?.[0].length;
    if (!indent) continue;
    hidden.push(SKIP.range(line.from, line.from + indent));
    decorations.push(HIDE.range(line.from, line.from + indent));
  }

  return {
    decorations: Decoration.set(decorations, true),
    hidden: Decoration.set(hidden, true),
  };
}

/** The bullet or number of a list item. */
function bullet(nodes: readonly LatexNode[], list: ListNode, index: number): string {
  // LaTeX counts the levels of both kinds of lists separately.
  const level = nodes.filter(
    (node) =>
      node.kind === 'list' &&
      node.name === list.name &&
      node.from <= list.from &&
      list.to <= node.to,
  ).length;
  if (list.name !== 'enumerate') return ['•', '–', '∗', '·'][(level - 1) % 4]!;
  if (level === 2) return `(${String.fromCharCode(97 + (index % 26))})`;
  return `${index + 1}.`;
}
