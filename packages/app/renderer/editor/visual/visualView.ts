/**
 * The visual view: the same CodeMirror text, with its LaTeX code hidden or drawn.
 *
 * @reda/core says what the text means and what each edit changes. This file connects that
 * to keys and clicks. It never changes the document by itself, so switching between the
 * views leaves the file exactly as it was.
 */

import { isolateHistory } from '@codemirror/commands';
import {
  Annotation,
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import {
  type DecorationSet,
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
} from '@codemirror/view';
import {
  readValueUse,
  valueMacros,
  addCaption,
  backspace,
  copyVisible,
  describeFormula,
  EMPTY_FORMULA,
  enter,
  findMacros,
  figureImage,
  isCode,
  isFigureCode,
  isFloat,
  isTallImage,
  keepCharacters,
  keepInFormula,
  moveFormula,
  pasteText,
  readReference,
  notesOn,
  removeFigure,
  replaceVisible,
  scanLatex,
  setFigurePlacement,
  setFigureWidth,
  textPosition,
  toggleStyle,
  typeText,
  type FigureNode,
  type FloatNode,
  type LatexNode,
  type Macro,
  type MathNode,
  type QuantityFields,
  type Range,
  type TextEdit,
} from '@reda/core/browser';
import { factsOf, setKnowledge } from '../documentFacts.ts';
import { documentHost } from './documentHost.ts';
import { drawDocument, type Drawing } from './drawing.ts';
import { dropMark } from './dropPlace.ts';
import { chooseImage, createFigureControls } from './figureControls.ts';
import { figureHost } from './figureWidget.ts';
import { createFormulaEditor } from './formulaEditor.ts';
import { drawFormula } from './mathRendering.ts';
import { CAPTION_ROW, partsEditing, PICTURE_ROW } from './partsEditing.ts';
import { partsHost } from './partsWidget.ts';
import { openNewQuantity, openQuantity } from './quantityEditor.ts';
import { quantityOffer } from './quantityOffer.ts';
import { referenceTips, targetOf } from './references.ts';
import { listingEditing } from './listingEditing.ts';
import { tableEditing } from './tableEditing.ts';
import { tableHost, type CellPlace } from './tableWidget.ts';

/** The parts with a caption. */
type Float = FloatNode;

/** An equation that is open in the equation editor. */
interface FormulaSession {
  /** Part of the document that the equation editor writes to. */
  range: Range;
  create: Tooltip['create'];
  /** Keys pressed before the equation editor was ready. */
  typedEarly: string[];
}

interface VisualState {
  nodes: LatexNode[];
  macros: Record<string, Macro>;
  /** Code that the user opened by clicking on it. */
  open: Range | null;
  formula: FormulaSession | null;
  /** Start of the figure, table or program code that is selected. */
  picked: number | null;
  /** The open cell of the selected table, or the selected part of a figure; see partsEditing.ts. */
  cell: CellPlace | null;
  drawing: Drawing;
}

const openCode = StateEffect.define<Range | null>();
const openFormula = StateEffect.define<FormulaSession | null>();
/** Selects a figure or a table, and opens a cell of the table or selects a part of the figure. */
const pickFloat = StateEffect.define<{ from: number; cell: CellPlace | null } | null>();
/** Marks edits that already follow the rules of the visual view. */
export const isRuled = Annotation.define<boolean>();
/** Marks edits by the equation editor, with the new range of its formula. */
const formulaRange = Annotation.define<Range>();

const touches = (range: Range, position: number) => range.from <= position && position <= range.to;

const visualState = StateField.define<VisualState>({
  create: (state) => build(state, null, null, null, null),

  update(value, transaction) {
    const { state, docChanged, changes } = transaction;
    let { open, formula, picked, cell } = value;
    const written = transaction.annotation(formulaRange);

    if (docChanged) {
      open &&= { from: changes.mapPos(open.from, -1), to: changes.mapPos(open.to, 1) };
      if (picked !== null) picked = changes.mapPos(picked, 1);
      if (formula && written) formula = { ...formula, range: written };
      else if (formula) {
        const { from, to } = formula.range;
        // After another edit of the same formula, the equation editor would be outdated.
        formula = changes.touchesRange(from, to)
          ? null
          : { ...formula, range: { from: changes.mapPos(from), to: changes.mapPos(to) } };
      }
    }
    // Opened parts close when the cursor leaves them.
    if (open && !touches(open, state.selection.main.head)) open = null;
    if (transaction.selection && !written) formula = null;
    // Taking back a change of the controls leaves them open for the next choice.
    const isUndo = transaction.isUserEvent('undo') || transaction.isUserEvent('redo');
    if (transaction.selection && !isUndo) picked = null;
    for (const effect of transaction.effects) {
      if (effect.is(openCode)) open = effect.value;
      if (effect.is(openFormula)) formula = effect.value;
      if (effect.is(pickFloat)) {
        picked = effect.value?.from ?? null;
        cell = effect.value?.cell ?? null;
      }
    }

    const isNew = transaction.effects.some((effect) => effect.is(setKnowledge));
    if (docChanged || isNew) return build(state, open, formula, picked, cell);
    if (open === value.open && picked === value.picked && cell === value.cell) {
      return formula === value.formula ? value : { ...value, formula };
    }
    const { nodes, macros } = value;
    const facts = factsOf(state, nodes);
    const drawing = drawDocument(state, nodes, macros, facts, open, picked, cell);
    return { nodes, macros, open, formula, picked, cell, drawing };
  },

  provide: (field) => [
    EditorView.decorations.from(field, ({ drawing }) => drawing.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).drawing.hidden),
    // The start of the drawn equation, so that the box appears at its left side.
    showTooltip.compute([field], (state) => {
      const { formula, nodes } = state.field(field);
      if (!formula) return null;
      const { from } = formula.range;
      const node = nodes.find((part) => part.kind === 'math' && touches(part, from));
      const start = node?.from ?? from;
      const line = state.doc.lineAt(start);
      const isAlone = state.doc.sliceString(line.from, start).trim() === '';
      return { pos: isAlone ? line.from : start, create: formula.create };
    }),
    showTooltip.compute([field], (state) => {
      const { picked, nodes } = state.field(field);
      if (picked === null) return null;
      const kind = nodes.find((node) => isFloat(node) && node.from === picked)?.kind;
      const create =
        kind === 'table'
          ? tables.controls
          : kind === 'listing'
            ? listings.controls
            : showFigureControls;
      return { pos: picked, create, above: true, strictSide: true };
    }),
    // The text cursor would suggest that typing goes there.
    EditorView.editorAttributes.compute([field], (state): Record<string, string> =>
      state.field(field).picked === null ? {} : { class: 'cm-picture-picked' },
    ),
  ],
});

function build(
  state: EditorState,
  open: Range | null,
  formula: FormulaSession | null,
  pickedBefore: number | null,
  cellBefore: CellPlace | null,
): VisualState {
  const text = state.doc.toString();
  const nodes = scanLatex(text);
  // It can be gone, or not simple enough to be drawn anymore.
  const node = nodes.find((part) => isFloat(part) && part.from === pickedBefore);
  const picked = node ? pickedBefore : null;
  // After undo, the table or figure can be smaller than before.
  const parts = node?.kind === 'figure' ? node.parts : [];
  const part = Math.min(cellBefore?.column ?? 0, parts.length - 1);
  const isWriting = cellBefore?.row === CAPTION_ROW && parts[part]?.caption;
  const cell =
    parts.length > 0
      ? { row: isWriting ? CAPTION_ROW : PICTURE_ROW, column: part }
      : node?.kind === 'table' && cellBefore
        ? {
            row: Math.min(cellBefore.row, node.grid.rows.length - 1),
            column: Math.min(cellBefore.column, node.grid.columns.length - 1),
          }
        : null;
  const facts = factsOf(state, nodes);
  // Equations can use the values too, and these cannot be drawn as LaTeX defines them.
  const macros = { ...findMacros(text), ...valueMacros(facts.values) };
  const drawing = drawDocument(state, nodes, macros, facts, open, picked, cell);
  return { nodes, macros, open, formula, picked, cell, drawing };
}

/** True where code is visible, so that keys must work as in the code view. */
function isCodeAt(state: EditorState, position: number): boolean {
  const { nodes, open } = state.field(visualState);
  return (open !== null && touches(open, position)) || isCode(nodes, position);
}

/** The parts of the open document, as the visual view sees them. */
export function visualNodes(state: EditorState): LatexNode[] {
  return state.field(visualState).nodes;
}

/** The code that the visual view does not show as text; null in the code view. */
export function hiddenRanges(state: EditorState): DecorationSet | null {
  return state.field(visualState, false)?.drawing.hidden ?? null;
}

/** The commands of the document that equations can use. */
export function drawnMacros(state: EditorState): Record<string, Macro> {
  return state.field(visualState, false)?.macros ?? {};
}

/** Turns an edit from @reda/core into one for CodeMirror. */
export function toTransaction(edit: TextEdit, userEvent: string): TransactionSpec {
  return {
    changes: edit.changes,
    ...(edit.cursor !== undefined && { selection: { anchor: edit.cursor } }),
    annotations: isRuled.of(true),
    scrollIntoView: true,
    userEvent,
  };
}

/** The fonts of the document, which decide about the characters that it can print. */
const fontsOf = (state: EditorState) => factsOf(state, visualNodes(state)).fonts;

/**
 * Turns an edit into one for CodeMirror, with commands for the new characters that would be
 * missing in the PDF.
 */
function toWritten(state: EditorState, edit: TextEdit, userEvent: string): TransactionSpec {
  return toTransaction(keepCharacters(state.doc.toString(), edit, fontsOf(state)), userEvent);
}

/** Makes deleting, cutting, pasting and dropping respect hidden code. */
const protectCode = EditorState.transactionFilter.of((transaction) => {
  const isByUser = ['delete', 'input', 'move'].some((event) => transaction.isUserEvent(event));
  if (!transaction.docChanged || !isByUser || transaction.annotation(isRuled)) return transaction;

  const state = transaction.startState;
  const { nodes } = state.field(visualState);
  const text = state.doc.toString();
  const edits: TextEdit[] = [];
  const plain: TextEdit = { changes: [] };
  let isInCode = false;
  transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    if (isCodeAt(state, from) && isCodeAt(state, to)) isInCode = true;
    plain.changes.push({ from, to, insert: inserted.toString() });
    const start = from === to ? textPosition(nodes, from) : from;
    const range = { from: start, to: Math.max(start, to) };
    edits.push(replaceVisible(text, nodes, range, inserted.toString()));
  });
  // Typed characters have their own rule, and accents that arrive in steps must not change.
  const isPasted = transaction.isUserEvent('input') && !transaction.isUserEvent('input.type');
  if (isInCode) {
    const cursor = transaction.newSelection.main.head;
    const written = isPasted && keepCharacters(text, { ...plain, cursor }, fontsOf(state));
    return written && written.changes !== plain.changes
      ? toTransaction(written, 'input.paste')
      : transaction;
  }
  const edit =
    edits.length === 1 ? edits[0]! : { changes: edits.flatMap(({ changes }) => changes) };
  if (transaction.isUserEvent('delete')) return toTransaction(edit, 'delete');
  return isPasted ? toWritten(state, edit, 'input.paste') : toTransaction(edit, 'input.paste');
});

/**
 * Leaves out hidden code that did not change.
 *
 * CodeMirror compares the page with the text to find out what was typed. In a caption with a
 * grid or picture below it, it misses the line break after that, and reports all the hidden
 * code behind the cursor as replaced by the same code.
 */
function withoutHiddenRest(state: EditorState, from: number, to: number, typed: string) {
  const rest = state.sliceDoc(from, to).replace(/\n$/, '');
  const isSame = state.selection.main.empty && rest !== '' && typed.endsWith(rest);
  return isSame ? { to: from, typed: typed.slice(0, -rest.length) } : { to, typed };
}

/** Marks a command that got a space after it, so that the user can go on with any letter. */
const spaceAdded = StateEffect.define();
/** Marks that the user has typed the space that is there already. */
const spaceUsed = StateEffect.define();
/** The place after such a space, until something else happens. */
const addedSpace = StateField.define<number | null>({
  create: () => null,
  update(value, transaction) {
    const { head } = transaction.newSelection.main;
    if (transaction.effects.some((effect) => effect.is(spaceAdded))) return head;
    if (transaction.effects.some((effect) => effect.is(spaceUsed))) return null;
    // The page can report the same cursor again.
    return transaction.docChanged || head !== value ? null : value;
  },
});

/**
 * Types in code that the user has opened. Characters that LaTeX would leave out are written as
 * commands there too, except in names, comments and listings.
 */
function typeInCode(view: EditorView, from: number, to: number, typed: string): boolean {
  const { state } = view;
  const space = state.field(addedSpace);
  // The page does not say on which side of the first space the second one was typed.
  if (typed === ' ' && from === to && (from === space || from + 1 === space)) {
    view.dispatch({ effects: spaceUsed.of(null) });
    return true;
  }
  const text = state.doc.toString();
  const plain = { changes: [{ from, to, insert: typed }], cursor: from + typed.length };
  const edit = keepCharacters(text, plain, fontsOf(state));
  if (edit === plain) return false;
  const last = edit.changes.at(-1)!;
  const isCommand = /\\[a-zA-Z]+ ?$/.test(last.insert);
  // Before a letter, the space is there already.
  if (isCommand && !last.insert.endsWith(' ')) {
    last.insert += ' ';
    edit.cursor! += 1;
  }
  const effects = isCommand ? [spaceAdded.of(null)] : [];
  view.dispatch({ ...toTransaction(edit, 'input.type'), effects });
  return true;
}

/** Writes typed characters so that LaTeX prints them. */
const typeAsText = EditorView.inputHandler.of((view, from, end, inserted) => {
  const { state } = view;
  const { to, typed } = withoutHiddenRest(state, from, end, inserted);
  // Accents and Asian letters arrive in steps that must not be changed.
  if (view.composing || state.readOnly) return false;
  if (isCodeAt(state, from)) return typeInCode(view, from, to, typed);
  const text = state.doc.toString();
  const nodes = visualNodes(state);
  const start = from === to ? textPosition(nodes, from) : from;
  const latex = typeText(typed, text.slice(Math.max(0, start - 40), start));
  const range = { from: start, to: Math.max(start, to) };
  view.dispatch(toWritten(state, replaceVisible(text, nodes, range, latex), 'input.type'));
  return true;
});

/**
 * Writes the commands for the characters of an input method, such as the emoji panel of Windows,
 * once it has finished.
 */
const finishComposing = EditorView.domEventHandlers({
  compositionend({ data }, view) {
    // The editor reads the finished text from the page a moment later.
    setTimeout(() => {
      const { state } = view;
      const { main } = state.selection;
      const from = main.head - data.length;
      const isThere = data !== '' && from >= 0 && state.sliceDoc(from, main.head) === data;
      if (!isThere || !main.empty || view.composing || !view.dom.isConnected) return;
      const before = state.sliceDoc(0, from) + state.sliceDoc(main.head);
      const plain = { changes: [{ from, to: from, insert: data }], cursor: main.head };
      const edit = keepCharacters(before, plain, fontsOf(state));
      if (edit === plain) return;
      edit.changes.at(-1)!.to = main.head;
      view.dispatch(toTransaction(edit, 'input.type'));
    }, 60);
    return false;
  },
});

type Rule = (text: string, nodes: LatexNode[], range: Range) => TextEdit | null;

/** Runs an editing rule for a key, unless the cursor is in visible code. */
function keyRule(rule: Rule, userEvent = 'input') {
  return (view: EditorView): boolean => {
    const { from, to, head } = view.state.selection.main;
    if (view.state.selection.ranges.length > 1 || isCodeAt(view.state, head)) return false;
    const nodes = visualNodes(view.state);
    const start = from === to ? textPosition(nodes, from) : from;
    const edit = rule(view.state.doc.toString(), nodes, { from: start, to: Math.max(start, to) });
    if (edit) view.dispatch(toTransaction(edit, userEvent));
    return true;
  };
}

/**
 * Backspace. Next to a picture it only selects it, so that one key never deletes a figure.
 */
function deleteBackward(view: EditorView): boolean {
  const { main, ranges } = view.state.selection;
  if (main.empty && ranges.length === 1 && !isCodeAt(view.state, main.head)) {
    const nodes = visualNodes(view.state);
    const start = textPosition(nodes, main.head);
    const figure = floatAround(nodes, start);
    if (figure && backspace(view.state.doc.toString(), nodes, start) === null) {
      pick(view, figure);
      return true;
    }
  }
  return backspaceRule(view);
}

const backspaceRule = keyRule(
  (text, nodes, range) =>
    range.from === range.to
      ? backspace(text, nodes, range.from)
      : replaceVisible(text, nodes, range),
  'delete.backward',
);

function deleteForward(view: EditorView): boolean {
  const { main } = view.state.selection;
  if (!main.empty || isCodeAt(view.state, main.head)) return false;
  // The editor knows where the next visible character ends.
  let next = view.moveByChar(EditorSelection.cursor(main.head), true).head;
  // The edge of bold text, for example, is a step of its own, but nothing to delete.
  if (/^(?:\\[a-z]+\s*\{|\})$/.test(view.state.sliceDoc(main.head, next))) {
    next = view.moveByChar(EditorSelection.cursor(next), true).head;
  }
  if (next <= main.head) return true;
  const range = { from: main.head, to: next };
  const { changes } = replaceVisible(view.state.doc.toString(), visualNodes(view.state), range);
  view.dispatch(
    changes.length > 0
      ? toTransaction({ changes, cursor: main.head }, 'delete.forward')
      : { selection: { anchor: next } },
  );
  return true;
}

const keys = keymap.of([
  { key: 'Backspace', run: deleteBackward },
  { key: 'Delete', run: deleteForward },
  {
    key: 'Enter',
    run: keyRule((text, nodes, range) =>
      range.from === range.to
        ? enter(text, nodes, range.from)
        : replaceVisible(text, nodes, range, '\n\n'),
    ),
  },
  {
    key: 'Shift-Enter',
    run: keyRule((text, nodes, range) => replaceVisible(text, nodes, range, '\\\\\n')),
  },
  { key: 'Mod-b', run: keyRule((text, nodes, range) => toggleStyle(text, nodes, range, 'bold')) },
  { key: 'Mod-i', run: keyRule((text, nodes, range) => toggleStyle(text, nodes, range, 'italic')) },
  {
    key: 'Escape',
    run: (view) => {
      const { open } = view.state.field(visualState);
      if (!open) return false;
      view.dispatch({ selection: { anchor: open.to }, effects: openCode.of(null) });
      return true;
    },
  },
]);

/** Finds the figure or table that a position is in or next to. */
const floatAround = (nodes: readonly LatexNode[], position: number) =>
  nodes.find((node): node is Float => isFloat(node) && touches(node, position));

/** The figure or table that is selected. */
function pickedFloat(state: EditorState): Float | null {
  const visual = state.field(visualState, false);
  if (!visual || visual.picked === null) return null;
  const isPicked = (node: LatexNode): node is Float => isFloat(node) && node.from === visual.picked;
  return visual.nodes.find(isPicked) ?? null;
}

/** The figure whose picture is selected. */
function pickedNode(state: EditorState): FigureNode | null {
  const node = pickedFloat(state);
  return node?.kind === 'figure' ? node : null;
}

/**
 * Selects a picture or a table, which opens its controls.
 *
 * @param cell Which part of a figure with several images; the first one without this.
 */
function pick(view: EditorView, node: Float, cell: CellPlace | null = null): void {
  const { from, to, caption } = node;
  const hasParts = node.kind === 'figure' && node.parts.length > 0;
  const place = hasParts ? (cell ?? { row: PICTURE_ROW, column: 0 }) : null;
  view.dispatch({
    selection: { anchor: caption?.from ?? to },
    effects: pickFloat.of({ from, cell: place }),
  });
  // The field of a caption takes the focus by itself.
  if (place?.row !== CAPTION_ROW) view.focus();
}

/** The part of the selected figure; null if it has only one image. */
const pickedPart = (state: EditorState): number | null =>
  pickedNode(state)?.parts.length ? (state.field(visualState).cell?.column ?? 0) : null;

/** The part of a figure that an element belongs to. */
const partOfElement = (element: Element): number =>
  Number(element.closest<HTMLElement>('.v-part')?.dataset['part'] ?? 0);

/** Puts the cursor at the end of the caption, or closes the controls if there is none. */
function goToCaption(view: EditorView, { caption }: Float): void {
  if (!caption) {
    unpick(view);
    return;
  }
  const anchor = textPosition(visualNodes(view.state), caption.to);
  view.dispatch({ selection: { anchor }, effects: pickFloat.of(null), scrollIntoView: true });
  view.focus();
}

/** Closes the controls. The cursor is in the caption then, or after the figure. */
function unpick(view: EditorView): void {
  view.dispatch({ effects: pickFloat.of(null) });
  view.focus();
}

/** Applies a change to a figure, as one step for undo. */
function changeFigure(view: EditorView, edit: TextEdit | null, userEvent = 'input.figure'): void {
  if (!edit) return;
  view.dispatch({
    ...toTransaction(edit, userEvent),
    annotations: [isRuled.of(true), isolateHistory.of('full')],
    scrollIntoView: edit.cursor !== undefined,
  });
}

/** Creates the controls of the selected figure. */
function showFigureControls(view: EditorView) {
  const figure = () => pickedNode(view.state);
  const change = (edit: (text: string, node: FigureNode) => TextEdit | null) => {
    const node = figure();
    if (node) changeFigure(view, edit(view.state.doc.toString(), node));
  };
  const onPart = (run: (node: FigureNode, part: number) => void) => {
    const node = figure();
    const part = pickedPart(view.state);
    if (node && part !== null) run(node, part);
  };
  return createFigureControls(view, {
    figure,
    part: () => pickedPart(view.state),
    onPartWidth: (percent) => onPart((node, part) => parts.setWidth(view, node, part, percent)),
    onMove: (direction) => onPart((node, part) => parts.move(view, node, part, direction)),
    onRemovePart: () => onPart((node, part) => parts.remove(view, node, part)),
    onAddBeside: () => {
      const node = figure();
      if (node) view.state.facet(figureHost)?.addImage(node.from, pickedPart(view.state) ?? 0);
    },
    onWidth: (percent) =>
      change((text, node) => {
        const natural = view.state.facet(figureHost)?.pictures.get(figureImage(text, node)).size;
        const isTall = natural ? isTallImage(natural) : false;
        return setFigureWidth(text, node, percent, isTall);
      }),
    onPlacement: (choice) =>
      change((text, node) => setFigurePlacement(text, visualNodes(view.state), node, choice)),
    onReplace: () => {
      const node = figure();
      if (node) replaceImage(view, node, pickedPart(view.state) ?? 0);
    },
    onEditCode: () => {
      const node = figure();
      if (node) showCode(view, node);
    },
    onClose: () => unpick(view),
  });
}

/** Lets the user choose another image for a figure. */
function replaceImage(view: EditorView, { from }: FigureNode, part: number): void {
  chooseImage(([image]) => view.state.facet(figureHost)?.replaceImage(from, part, image!));
}

/** Finds the figure that a part of the page belongs to, for example where a file is dropped. */
export function figureOfElement(view: EditorView, target: EventTarget | null): FigureNode | null {
  const node = floatOfElement(view, target instanceof Element ? target.closest('.v-figure') : null);
  return node?.kind === 'figure' ? node : null;
}

/** Finds the figure or table that an element shows. */
function floatOfElement(view: EditorView, element: Element | null): Float | null {
  if (!element || !view.contentDOM.contains(element)) return null;
  const position = view.posAtDOM(element);
  const { doc } = view.state;
  // This is the start or the end of the lines with the figure.
  return (
    visualNodes(view.state).find(
      (node): node is Float =>
        isFloat(node) &&
        doc.lineAt(node.from).from <= position &&
        position <= doc.lineAt(node.to).to,
    ) ?? null
  );
}

/** The picture that is selected: the start of its figure and which of its parts it is, or null. */
export function pickedFigure(state: EditorState): { from: number; part: number } | null {
  const node = pickedNode(state);
  return node && { from: node.from, part: pickedPart(state) ?? 0 };
}

/** Selects a part of a figure after a change of the text. */
export const pickPart = (from: number, part: number): StateEffect<unknown> =>
  pickFloat.of({ from, cell: { row: PICTURE_ROW, column: part } });
/** The selected figure or table, or the text of its open cell; null if none is selected. */
export function pickedPlace(state: EditorState): Range | null {
  const node = pickedFloat(state);
  if (!node) return null;
  const { cell } = state.field(visualState);
  const open = node.kind === 'table' && cell && node.grid.rows[cell.row]?.cells[cell.column];
  return open && open.from < open.to ? open : { from: node.from, to: node.from };
}

/** Puts the cursor in the caption of a figure or table on that side, or in the text there. */
function leaveFloat(view: EditorView, node: Float, direction: 'up' | 'down'): void {
  const { doc } = view.state;
  const nodes = visualNodes(view.state);
  const goTo = (position: number) => {
    view.dispatch({
      selection: { anchor: textPosition(nodes, position) },
      effects: pickFloat.of(null),
      scrollIntoView: true,
    });
    view.focus();
  };
  const { caption } = node;
  if (node.kind !== 'figure' && caption) {
    const isAbove = node.kind === 'table' ? caption.from < node.gridFrom : !node.isBelow;
    if (isAbove && direction === 'up') return goTo(caption.to);
    if (!isAbove && direction === 'down') return goTo(caption.from);
  }
  if (direction === 'up') return goTo(Math.max(doc.lineAt(node.from).from - 1, 0));
  const next = doc.lineAt(node.to).to + 1;
  if (next <= doc.length) return goTo(next);
  changeFigure(view, {
    changes: [{ from: node.to, to: node.to, insert: '\n\n' }],
    cursor: node.to + 2,
  });
  view.focus();
}

/** Keys for a selected picture or table. Returns false for keys that do what they always do. */
function pressKeyOnFloat(view: EditorView, event: KeyboardEvent): boolean {
  const node = pickedFloat(view.state);
  if (!node || event.ctrlKey || event.altKey || event.metaKey) return false;
  const part = pickedPart(view.state);
  if (node.kind === 'figure' && part !== null) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step && node.parts[part + step]) {
      pick(view, node, { row: PICTURE_ROW, column: part + step });
      return true;
    }
    if (event.key === 'Enter' && node.parts[part]?.caption) {
      pick(view, node, { row: CAPTION_ROW, column: part });
      return true;
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && node.parts.length > 1) {
      parts.remove(view, node, part);
      return true;
    }
  }
  switch (event.key) {
    case 'Escape':
      unpick(view);
      return true;
    case 'Enter':
      if (node.kind === 'table') {
        view.dispatch({ effects: pickFloat.of({ from: node.from, cell: { row: 0, column: 0 } }) });
      } else goToCaption(view, node);
      return true;
    case 'Backspace':
    case 'Delete':
      changeFigure(view, removeFigure(view.state.doc.toString(), node));
      return true;
    case 'ArrowUp':
    case 'ArrowLeft':
      leaveFloat(view, node, 'up');
      return true;
    case 'ArrowDown':
    case 'ArrowRight':
      leaveFloat(view, node, 'down');
      return true;
    case 'Tab':
      if (event.shiftKey) return false;
      view.dom.querySelector<HTMLElement>('.figure-controls button:enabled')?.focus();
      return true;
    default:
      return false;
  }
}

const tables = tableEditing({
  nodes: (view) => visualNodes(view.state),
  tableOf(view, element) {
    const node = floatOfElement(view, element);
    return node?.kind === 'table' ? node : null;
  },
  picked(view) {
    const table = pickedFloat(view.state);
    return table?.kind === 'table' ? { table, cell: view.state.field(visualState).cell } : null;
  },
  pick: ({ from }, cell) => pickFloat.of({ from, cell }),
  unpick,
  toTransaction,
  ruled: () => isRuled.of(true),
  fonts: (view) => fontsOf(view.state),
  showCode,
  leave: leaveFloat,
});

const parts = partsEditing({
  figureOf(view, element) {
    const node = floatOfElement(view, element);
    return node?.kind === 'figure' ? node : null;
  },
  pick,
  pickEffect: ({ from }, cell) => pickFloat.of({ from, cell }),
  unpick,
  goToCaption,
  toTransaction,
  ruled: () => isRuled.of(true),
});

const listings = listingEditing({
  listingOf(view, element) {
    const node = floatOfElement(view, element);
    return node?.kind === 'listing' ? node : null;
  },
  picked(view) {
    const node = pickedFloat(view.state);
    return node?.kind === 'listing' ? node : null;
  },
  pick,
  unpick,
  change: changeFigure,
  showCode,
});

/**
 * Copies the code of a selected picture. Returns null if there is none.
 *
 * @param withNotes True to take its notes along, when it moves to another place.
 */
function copyPicture(view: EditorView, event: ClipboardEvent, withNotes = false): Float | null {
  const figure = pickedFloat(view.state);
  if (!figure || !event.clipboardData) return null;
  const notes = withNotes ? notesOn(view.state.doc.toString(), figure) : '';
  event.clipboardData.setData('text/plain', notes + view.state.sliceDoc(figure.from, figure.to));
  event.preventDefault();
  return figure;
}

/** Parts that are drawn as one element and can be opened. */
const canOpen = (node: LatexNode) =>
  node.kind === 'math' || node.kind === 'chip' || node.kind === 'frame';

/** Clicks open an equation in its editor, and anything else as code. */
const domEvents = EditorView.domEventHandlers({
  copy: (event, view) => copyPicture(view, event) !== null,
  cut(event, view) {
    const figure = copyPicture(view, event, true);
    if (figure) changeFigure(view, removeFigure(view.state.doc.toString(), figure), 'delete.cut');
    return figure !== null;
  },
  keydown(event, view) {
    if (pressKeyOnFloat(view, event)) {
      event.preventDefault();
      return true;
    }
    // The equation editor needs a moment to appear. Keys pressed until then are for it.
    const { formula } = view.state.field(visualState);
    if (!formula || event.ctrlKey || event.altKey || event.metaKey) return false;
    formula.typedEarly.push(event.key);
    event.preventDefault();
    return true;
  },
  click(event, view) {
    if (event.target instanceof Element && listings.click(view, event.target)) return true;
    const button = event.target instanceof Element && event.target.closest('[data-figure-action]');
    const figure = button && figureOfElement(view, button);
    if (!button || !figure) return false;
    const action = button.getAttribute('data-figure-action');
    const part = partOfElement(button);
    if (action === 'find') replaceImage(view, figure, part);
    else if (action === 'add-part-caption') parts.addCaption(view, figure, part);
    else {
      changeFigure(view, addCaption(view.state.doc.toString(), figure));
      view.focus();
    }
    return true;
  },
  mousedown(event, view) {
    const isLeft = event.target instanceof Element && event.button === 0;
    if (isLeft && listings.mousedown(view, event.target as Element)) {
      event.preventDefault();
      return true;
    }
    const figure = figureOfElement(view, event.target);
    if (figure && event.target instanceof Element && event.button === 0) {
      event.preventDefault();
      // A click beside the picture closes the controls. Buttons wait for the complete click.
      if (event.target.closest('[data-figure-action]')) return true;
      const column = partOfElement(event.target);
      if (event.target.closest('.v-picture')) pick(view, figure, { row: PICTURE_ROW, column });
      else if (event.target.closest('.v-part-caption')) {
        pick(view, figure, { row: CAPTION_ROW, column });
      } else view.dispatch({ selection: { anchor: figure.caption?.to ?? figure.to } });
      return true;
    }
    const element = event.target instanceof Element ? event.target.closest('.v-open') : null;
    if (!element || event.button !== 0) return false;
    event.preventDefault();
    // For a block, this is the start of its line, which can be before the code itself.
    const position = view.posAtDOM(element);
    const node = visualNodes(view.state).find((part) => canOpen(part) && part.from >= position);
    if (node) openNode(view, node);
    return true;
  },
});

/** Opens an equation, or shows the code of another part. */
function openNode(view: EditorView, node: LatexNode): void {
  const text = view.state.doc.toString();
  const { macros } = view.state.field(visualState);
  // The title is one of the settings too.
  const isSettings =
    (node.kind === 'frame' && node.part === 'start') ||
    (node.kind === 'chip' && node.label === 'Title');
  const host = view.state.facet(documentHost);
  if (isSettings && host) {
    host.openSettings();
    return;
  }
  const value = readValueUse(text, node, factsOf(view.state, visualNodes(view.state)).values);
  if (host && value) {
    host.openValue(value.command);
    return;
  }
  if (host && readReference(text, node)) {
    const target = targetOf(text, node, factsOf(view.state, visualNodes(view.state)));
    if (target) host.goToTarget(target);
    else host.changeReference(node);
    return;
  }
  if (openQuantity(view, node, quantityActions)) return;
  if (node.kind === 'math') {
    const { latex, editable } = describeFormula(text, node);
    const canDraw = latex === '' || drawFormula(latex, node.display, macros) !== null;
    if (editable && canDraw) {
      startFormulaEditor(view, node, editable, latex);
      return;
    }
  }
  showCode(view, node);
}

const quantityActions = { ruled: () => isRuled.of(true), showCode };

/** Opens the box for a new number with its unit, in place of a part of the text. */
export const startQuantity = (view: EditorView, place: Range, fields: QuantityFields): void =>
  openNewQuantity(view, place, fields, quantityActions);

/** Opens the box for a selected quantity. Returns false if something else is selected. */
export function startQuantityAt(view: EditorView, { from, to }: Range): boolean {
  const node = visualNodes(view.state).find(
    (part) => part.kind === 'chip' && part.from <= from && to <= part.to,
  );
  return node !== undefined && from < to && openQuantity(view, node, quantityActions);
}

function showCode(view: EditorView, { from, to }: Range, cursor?: number): void {
  // Behind the first bracket is usually the text that the user wants to change.
  const bracket = view.state.doc.sliceString(from, to).indexOf('{');
  const anchor = cursor ?? (bracket === -1 ? to : from + bracket + 1);
  view.dispatch({
    selection: { anchor },
    effects: [openCode.of({ from, to }), EditorView.scrollIntoView(anchor, { y: 'nearest' })],
  });
  view.focus();
}

function startFormulaEditor(view: EditorView, node: MathNode, range: Range, latex: string): void {
  const source = view.state.doc.sliceString(range.from, range.to);
  /** Finds the equation again, because edits can have moved it. */
  const current = () => {
    const { formula, nodes } = view.state.field(visualState);
    if (!formula) return null;
    const { from, to } = formula.range;
    const found = nodes.find((part) => part.kind === 'math' && touches(part, from));
    return found && { from, to, node: found, code: view.state.doc.sliceString(from, to) };
  };

  const canMove = moveFormula(view.state.doc.toString(), visualNodes(view.state), node) !== null;
  const move = {
    label: node.display ? 'Put in the text' : 'Center on its own line',
    run: () => {
      const now = current();
      if (now?.node.kind !== 'math') return;
      const { state } = view;
      const edit = moveFormula(state.doc.toString(), visualNodes(state), now.node);
      if (!edit) return;
      view.dispatch(toTransaction(edit, 'input'));
      openFormulaAt(view, view.state.selection.main.head);
    },
  };

  const typedEarly: string[] = [];
  const create = () =>
    createFormulaEditor(view, {
      typedEarly,
      latex,
      source,
      macros: view.state.field(visualState).macros,
      keep: (formula) => keepInFormula(formula, fontsOf(view.state)),
      onChange: (insert) => {
        const now = current();
        if (!now || now.code === insert) return;
        const { from, to } = now;
        view.dispatch({
          changes: { from, to, insert },
          annotations: [formulaRange.of({ from, to: from + insert.length }), isRuled.of(true)],
          userEvent: 'input.formula',
        });
      },
      onClose: () => {
        const now = current();
        if (now) {
          const { from, to } = now.node;
          view.dispatch(
            // An equation without contents would only be an invisible rest in the file.
            now.code === EMPTY_FORMULA
              ? toTransaction({ changes: [{ from, to, insert: '' }], cursor: from }, 'delete')
              : { selection: { anchor: to } },
          );
        }
        view.focus();
      },
      move: canMove ? move : null,
      onEditCode: () => {
        const now = current();
        if (now) showCode(view, now.node);
      },
    });
  view.dispatch({
    selection: { anchor: node.to },
    effects: openFormula.of({ range, create, typedEarly }),
  });
}

/** Opens the equation at a position. Returns false if there is none. */
export function openFormulaAt(view: EditorView, position: number): boolean {
  const node = visualNodes(view.state).find(
    (part) => part.kind === 'math' && touches(part, position),
  );
  if (node) openNode(view, node);
  return node !== undefined;
}

/** Shows the code at a position if it is hidden, for example because of an error in it. */
export function revealCodeAt(view: EditorView, position: number): void {
  const node = visualNodes(view.state).find((part) =>
    isFloat(part)
      ? position === part.from || isFigureCode(part, position)
      : canOpen(part) && part.from <= position && position < part.to,
  );
  if (node) showCode(view, node, position);
}

/** Selects the picture at a position. Returns false if there is none. */
export function pickFigureAt(view: EditorView, position: number): boolean {
  const node = floatAround(visualNodes(view.state), position);
  const part =
    node?.kind === 'figure' ? node.parts.findIndex((other) => touches(other, position)) : 0;
  if (node) pick(view, node, { row: PICTURE_ROW, column: Math.max(part, 0) });
  return node !== undefined;
}

/** Everything that turns the code editor into the visual one. */
export function visualView(): Extension {
  return [
    visualState,
    tableHost.of(tables.host),
    partsHost.of(parts.host),
    dropMark,
    referenceTips((view) => view.state.field(visualState), showCode),
    protectCode,
    addedSpace,
    // Its keys only do something while its button is there, so they come before all others.
    Prec.highest(quantityOffer(visualNodes, quantityActions)),
    finishComposing,
    Prec.highest([typeAsText, keys]),
    Prec.highest(domEvents),
    EditorView.clipboardInputFilter.of((text, state) =>
      isCodeAt(state, state.selection.main.head) ? text : pasteText(text.replaceAll('\r\n', '\n')),
    ),
    EditorView.clipboardOutputFilter.of((text, state) => {
      const { from, to, empty } = state.selection.main;
      if (empty || state.selection.ranges.length > 1 || isCodeAt(state, from)) return text;
      return copyVisible(state.doc.toString(), visualNodes(state), { from, to });
    }),
    EditorView.editorAttributes.of({ class: 'cm-visual' }),
    EditorView.contentAttributes.of({ 'aria-label': 'Document' }),
  ];
}
