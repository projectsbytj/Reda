/**
 * The small box in which a number and its unit are changed, or a new one is written.
 *
 * The unit is typed as normal text, such as "N m". The document changes once, when the box is
 * closed, so that one step of undo takes it back and half a unit is never in the file. A line in
 * the box shows what the PDF will print, or what is wrong.
 */

import { isolateHistory } from '@codemirror/commands';
import {
  Annotation,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from '@codemirror/state';
import {
  EditorView,
  runScopeHandlers,
  showTooltip,
  type Tooltip,
  type TooltipView,
} from '@codemirror/view';
import {
  changeQuantity,
  COMMON_UNITS,
  insertQuantity,
  QuantityProblem,
  quantityFields,
  readQuantity,
  scanLatex,
  type LatexNode,
  type QuantityEdit,
  type QuantityFields,
  type QuantityKind,
  type Range,
  type TextEdit,
} from '@reda/core/browser';
import { factsOf, mainFileOf } from '../documentFacts.ts';
import { documentHost } from './documentHost.ts';

/** What the visual view does for the box. */
export interface QuantityActions {
  /** Marks an edit that already follows the rules of the visual view. */
  ruled: () => Annotation<boolean>;
  showCode: (view: EditorView, node: Range) => void;
}

interface Session {
  /** The quantity, or the text that a new one replaces. It moves along with other edits. */
  range: Range;
  create: Tooltip['create'];
}

/** Opens the box, or closes it with null. */
const setSession = StateEffect.define<Session | null>();

const session = StateField.define<Session | null>({
  create: () => null,
  update(value, { effects, changes, docChanged, selection }) {
    const effect = effects.find((entry) => entry.is(setSession));
    if (effect) return effect.value;
    if (!value || selection) return null;
    if (!docChanged) return value;
    const { from, to } = value.range;
    // After another edit of the same quantity, the fields would be outdated.
    if (changes.touchesRange(from, to)) return null;
    return { ...value, range: { from: changes.mapPos(from), to: changes.mapPos(to) } };
  },
  provide: (field) =>
    showTooltip.compute([field], (state) => {
      const open = state.field(field);
      return open && { pos: open.range.from, create: open.create };
    }),
});

/** Needed once in every editor that can open the box. */
export const quantityEditor: Extension = session;

const LABELS: Record<QuantityKind, string[]> = {
  quantity: ['Number'],
  number: ['Number'],
  unit: [],
  angle: ['Angle'],
  range: ['From', 'To'],
  list: ['Numbers'],
};

/** Turns the edit into one step for undo. */
function dispatchEdit(
  view: EditorView,
  edit: TextEdit,
  { ruled }: Pick<QuantityActions, 'ruled'>,
  cursor?: number,
): void {
  const anchor = edit.cursor ?? cursor;
  view.dispatch({
    changes: edit.changes,
    ...(anchor !== undefined && { selection: { anchor } }),
    effects: setSession.of(null),
    annotations: [ruled(), isolateHistory.of('full')],
    userEvent: 'input.quantity',
  });
}

/** Says what to add when the settings are in another file, which Reda does not change. */
function explainPackage(view: EditorView): void {
  const main = mainFileOf(view.state) ?? 'the main file';
  view.state
    .facet(documentHost)
    ?.tell(
      `Numbers with units need a package. Add \\usepackage{siunitx} in ${main}, on its own line below \\documentclass.`,
    );
}

/** Writes a new quantity. The document gets the package siunitx if it does not have it. */
export function writeQuantity(
  view: EditorView,
  edit: QuantityEdit,
  actions: Pick<QuantityActions, 'ruled'>,
): void {
  dispatchEdit(view, edit, actions);
  if (edit.needsPackage) explainPackage(view);
}

/** Opens the box for a quantity of the text. Returns false if Reda does not understand it. */
export function openQuantity(view: EditorView, node: LatexNode, actions: QuantityActions): boolean {
  const { state } = view;
  const text = state.doc.toString();
  const { units } = factsOf(state);
  const quantity = readQuantity(text, node, units);
  if (!quantity) return false;
  const before = quantityFields(text, quantity, units);
  const { from, to } = quantity;

  const current = () => {
    const open = view.state.field(session);
    const now = open && view.state.doc.toString();
    const place =
      now && scanLatex(now).find((part) => part.kind === 'chip' && part.from === open.range.from);
    return place ? { now, found: readQuantity(now, place, units) } : null;
  };
  const read = (after: QuantityFields) => {
    const place = current();
    return place?.found ? changeQuantity(place.now, place.found, before, after, units) : null;
  };
  openBox(view, { from, to }, to, {
    kind: quantity.kind,
    fields: before,
    read,
    write: (edit) => {
      const end = view.state.field(session)!.range.to;
      const shift = edit.changes.reduce((sum, c) => sum + c.insert.length - (c.to - c.from), 0);
      if (edit.changes.length > 0) dispatchEdit(view, edit, actions, end + shift);
      else close(view);
    },
    editCode: () => {
      const place = current();
      const now = place?.found;
      close(view);
      if (now) actions.showCode(view, now);
    },
  });
  return true;
}

/**
 * Opens the box for a new quantity.
 *
 * @param place The text that it replaces, or the place of the cursor.
 * @param fields What is in the fields at the start.
 */
export function openNewQuantity(
  view: EditorView,
  place: Range,
  fields: QuantityFields,
  actions: Pick<QuantityActions, 'ruled'>,
): void {
  openBox(view, place, place.to, {
    kind: 'quantity',
    fields,
    read: (after) => {
      const open = view.state.field(session);
      const { units } = factsOf(view.state);
      return open && insertQuantity(view.state.doc.toString(), open.range, after, units);
    },
    write: (edit) => writeQuantity(view, edit, actions),
    editCode: null,
  });
}

function close(view: EditorView): void {
  if (view.state.field(session)) view.dispatch({ effects: setSession.of(null) });
}

interface BoxOptions {
  kind: QuantityKind;
  fields: QuantityFields;
  /** Calculates the edit for the fields. Null if the quantity is not there anymore. */
  read: (fields: QuantityFields) => QuantityEdit | QuantityProblem | null;
  write: (edit: QuantityEdit) => void;
  /** Null for a new quantity, which has no code yet. */
  editCode: (() => void) | null;
}

function openBox(view: EditorView, range: Range, cursor: number, options: BoxOptions): void {
  view.dispatch({
    selection: { anchor: cursor },
    effects: setSession.of({ range, create: () => createBox(view, options) }),
  });
}

let boxes = 0;

/** Creates the box. CodeMirror calls this when it shows it. */
function createBox(
  view: EditorView,
  { kind, fields, read, write, editCode }: BoxOptions,
): TooltipView {
  const id = `quantity-units-${++boxes}`;
  const dom = document.createElement('div');
  dom.className = 'quantity-editor';
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', 'Number with unit');

  const row = document.createElement('div');
  row.className = 'quantity-fields';
  const addField = (label: string, value: string, className: string) => {
    const element = document.createElement('label');
    const name = document.createElement('span');
    const input = document.createElement('input');
    name.textContent = label;
    input.value = value;
    input.className = className;
    input.spellcheck = false;
    input.autocomplete = 'off';
    element.append(name, input);
    row.append(element);
    return input;
  };
  const labels = LABELS[kind];
  const numbers = labels.map((label, index) =>
    addField(label, fields.numbers[index] ?? '', 'quantity-number'),
  );
  const unit = fields.unit === null ? null : addField('Unit', fields.unit, 'quantity-unit');
  if (unit) {
    const list = document.createElement('datalist');
    list.id = id;
    for (const value of COMMON_UNITS) list.append(new Option(value, value));
    unit.setAttribute('list', id);
    unit.placeholder = 'N m';
    row.append(list);
  }

  const status = document.createElement('div');
  status.className = 'quantity-status';
  status.setAttribute('role', 'status');
  const buttons = document.createElement('div');
  buttons.className = 'formula-editor-buttons';
  const button = (label: string, onClick: () => void) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', onClick);
    buttons.append(element);
  };

  /** False as soon as the box has done its work, because removing it takes the focus away. */
  let isOpen = true;
  let isTouched = false;
  const typed = (): QuantityFields => ({
    numbers: numbers.map((input) => input.value),
    unit: unit?.value ?? null,
  });
  const isEmpty = () => typed().numbers.every((text) => !text.trim()) && !unit?.value.trim();

  const show = () => {
    const result = read(typed());
    const isProblem = result instanceof QuantityProblem;
    // An empty box is no mistake yet.
    const isNew = editCode === null && isEmpty();
    for (const input of [...numbers, ...(unit ? [unit] : [])]) {
      const isWrong = isProblem && !isNew && result.field === (input === unit ? 'unit' : 'number');
      input.setAttribute('aria-invalid', String(isWrong));
    }
    status.classList.toggle('quantity-problem', isProblem && !isNew);
    status.textContent = isNew
      ? 'Type the unit as text, such as N m or m/s^2.'
      : isProblem
        ? result.message
        : result?.shown
          ? `In the PDF: ${result.shown}`
          : '';
    return result;
  };

  /**
   * Writes what was typed and closes the box.
   *
   * @param isForced True to close it also with a mistake. The document keeps the old code then.
   * @param keepsFocus False when the user has clicked somewhere else.
   */
  const finish = (isForced: boolean, keepsFocus = true) => {
    if (!isOpen || !view.dom.isConnected) return;
    const result = isTouched ? show() : null;
    if (result instanceof QuantityProblem && !isForced) {
      (result.field === 'unit' ? unit : numbers[0])?.focus();
      return;
    }
    isOpen = false;
    if (result && !(result instanceof QuantityProblem)) write(result);
    else close(view);
    if (keepsFocus) view.focus();
  };

  if (editCode) {
    button('Edit as code', () => {
      isOpen = false;
      editCode();
    });
  }
  button('Done', () => finish(false));
  dom.append(row, status, buttons);

  dom.addEventListener('input', () => {
    isTouched = true;
    show();
  });
  dom.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (
      event.key === 'Escape' ||
      (event.key === 'Enter' && event.target instanceof HTMLInputElement)
    ) {
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Escape');
      return;
    }
    // Saving and the other commands are those of the editor. The rest belongs to the field.
    const isOwn = /^(?:[acvxzy]|Arrow.*|Backspace|Delete|Home|End|Insert|Control|Meta)$/i;
    if (!(event.ctrlKey || event.metaKey) || isOwn.test(event.key)) return;
    finish(true);
    if (runScopeHandlers(view, event, 'editor')) event.preventDefault();
    event.stopPropagation();
  });
  dom.addEventListener('focusout', ({ relatedTarget }) => {
    const isInside = relatedTarget instanceof Node && dom.contains(relatedTarget);
    // Another window can have the focus for a moment. The box stays open then.
    if (isInside || !document.hasFocus() || !dom.isConnected) return;
    finish(true, false);
  });
  // Many buttons keep the focus where it is, so a click has to be noticed too.
  const onPress = ({ target }: MouseEvent) => {
    if (target instanceof Node && !dom.contains(target)) finish(true, false);
  };
  document.addEventListener('mousedown', onPress, { capture: true });

  // The unit is often chosen from the list with the mouse, which reports no key.
  return {
    dom,
    mount: () => {
      const first = numbers.find((input) => input.value === '') ?? numbers[0] ?? unit;
      first?.focus();
      first?.select();
      isTouched = editCode === null && !isEmpty();
      show();
    },
    destroy: () => {
      isOpen = false;
      document.removeEventListener('mousedown', onPress, { capture: true });
    },
  };
}

/** True while the box is open, so that nothing else appears beside it. */
export const hasQuantityBox = (state: EditorState): boolean =>
  (state.field(session, false) ?? null) !== null;
