/**
 * The visual view: the same CodeMirror text, with its LaTeX code hidden or drawn.
 *
 * @reda/core says what the text means and what each edit changes. This file connects that
 * to keys and clicks. It never changes the document by itself, so switching between the
 * views leaves the file exactly as it was.
 */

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
import { EditorView, keymap, showTooltip, type Tooltip } from '@codemirror/view';
import {
  backspace,
  copyVisible,
  describeFormula,
  EMPTY_FORMULA,
  enter,
  findMacros,
  isCode,
  moveFormula,
  pasteText,
  replaceVisible,
  scanLatex,
  textPosition,
  toggleStyle,
  typeText,
  type LatexNode,
  type Macro,
  type MathNode,
  type Range,
  type TextEdit,
} from '@reda/core/browser';
import { drawDocument, type Drawing } from './drawing.ts';
import { createFormulaEditor } from './formulaEditor.ts';
import { drawFormula } from './mathRendering.ts';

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
  drawing: Drawing;
}

const openCode = StateEffect.define<Range | null>();
const openFormula = StateEffect.define<FormulaSession | null>();
/** Marks edits that already follow the rules of the visual view. */
const isRuled = Annotation.define<boolean>();
/** Marks edits by the equation editor, with the new range of its formula. */
const formulaRange = Annotation.define<Range>();

const touches = (range: Range, position: number) => range.from <= position && position <= range.to;

const visualState = StateField.define<VisualState>({
  create: (state) => build(state, null, null),

  update(value, transaction) {
    const { state, docChanged, changes } = transaction;
    let { open, formula } = value;
    const written = transaction.annotation(formulaRange);

    if (docChanged) {
      open &&= { from: changes.mapPos(open.from, -1), to: changes.mapPos(open.to, 1) };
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
    for (const effect of transaction.effects) {
      if (effect.is(openCode)) open = effect.value;
      if (effect.is(openFormula)) formula = effect.value;
    }

    if (docChanged) return build(state, open, formula);
    if (open === value.open) return formula === value.formula ? value : { ...value, formula };
    const { nodes, macros } = value;
    return { nodes, macros, open, formula, drawing: drawDocument(state, nodes, macros, open) };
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
  ],
});

function build(
  state: EditorState,
  open: Range | null,
  formula: FormulaSession | null,
): VisualState {
  const text = state.doc.toString();
  const nodes = scanLatex(text);
  const macros = findMacros(text);
  return { nodes, macros, open, formula, drawing: drawDocument(state, nodes, macros, open) };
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

/** Makes deleting, cutting, pasting and dropping respect hidden code. */
const protectCode = EditorState.transactionFilter.of((transaction) => {
  const isByUser = ['delete', 'input', 'move'].some((event) => transaction.isUserEvent(event));
  if (!transaction.docChanged || !isByUser || transaction.annotation(isRuled)) return transaction;

  const state = transaction.startState;
  const { nodes } = state.field(visualState);
  const text = state.doc.toString();
  const edits: TextEdit[] = [];
  let isInCode = false;
  transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    if (isCodeAt(state, from) && isCodeAt(state, to)) isInCode = true;
    const start = from === to ? textPosition(nodes, from) : from;
    const range = { from: start, to: Math.max(start, to) };
    edits.push(replaceVisible(text, nodes, range, inserted.toString()));
  });
  if (isInCode) return transaction;
  const edit =
    edits.length === 1 ? edits[0]! : { changes: edits.flatMap(({ changes }) => changes) };
  return toTransaction(edit, transaction.isUserEvent('delete') ? 'delete' : 'input.paste');
});

/** Writes typed characters so that LaTeX prints them. */
const typeAsText = EditorView.inputHandler.of((view, from, to, typed) => {
  const { state } = view;
  // Accents and Asian letters arrive in steps that must not be changed.
  if (view.composing || state.readOnly || isCodeAt(state, from)) return false;
  const text = state.doc.toString();
  const nodes = visualNodes(state);
  const start = from === to ? textPosition(nodes, from) : from;
  const latex = typeText(typed, text.slice(Math.max(0, start - 40), start));
  const range = { from: start, to: Math.max(start, to) };
  view.dispatch(toTransaction(replaceVisible(text, nodes, range, latex), 'input.type'));
  return true;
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
  {
    key: 'Backspace',
    run: keyRule(
      (text, nodes, range) =>
        range.from === range.to
          ? backspace(text, nodes, range.from)
          : replaceVisible(text, nodes, range),
      'delete.backward',
    ),
  },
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

/** Parts that are drawn as one element and can be opened. */
const canOpen = (node: LatexNode) =>
  node.kind === 'math' || node.kind === 'chip' || node.kind === 'frame';

/** Clicks open an equation in its editor, and anything else as code. */
const domEvents = EditorView.domEventHandlers({
  keydown(event, view) {
    // The equation editor needs a moment to appear. Keys pressed until then are for it.
    const { formula } = view.state.field(visualState);
    if (!formula || event.ctrlKey || event.altKey || event.metaKey) return false;
    formula.typedEarly.push(event.key);
    event.preventDefault();
    return true;
  },
  mousedown(event, view) {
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
  const { nodes, macros } = view.state.field(visualState);
  if (node.kind === 'chip' && node.label === 'Title') {
    // The title itself is written in the settings at the start of the document.
    const title = /^[^%\n]*?\\title\s*\{/m.exec(text);
    const settings = nodes.find(({ kind }) => kind === 'frame');
    if (title && settings && title.index < settings.to) {
      showCode(view, settings, title.index + title[0].length);
      return;
    }
  }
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
  const node = visualNodes(view.state).find(
    (part) => canOpen(part) && part.from <= position && position < part.to,
  );
  if (node) showCode(view, node, position);
}

/** Everything that turns the code editor into the visual one. */
export function visualView(): Extension {
  return [
    visualState,
    protectCode,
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
