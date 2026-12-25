/**
 * The box under an equation in which it can be edited by clicking and typing.
 *
 * Every change goes into the document at once, so saving and the drawn equation are always
 * up to date. If nothing is changed, the document is not touched either.
 */

import { MathfieldElement } from 'mathlive';
import type { EditorView, TooltipView } from '@codemirror/view';
import {
  EMPTY_FORMULA,
  mergeFormula,
  toStandardLatex,
  unwrapFormula,
  type Macro,
} from '@reda/core/browser';

/**
 * Typing these letters gives MathLive's own commands for d, e and i. They look different
 * from what LaTeX prints for the same letters, so the letters stay letters.
 */
const UNWANTED_SHORTCUTS = ['dx', 'dy', 'dt', 'ee', 'ii', 'jj'];

export interface FormulaEditorOptions {
  /** The LaTeX to show, with the environment around several lines. */
  latex: string;
  /** The part of the document that is replaced. */
  source: string;
  macros: Record<string, Macro>;
  /** Writes commands for characters that LaTeX would leave out of the formula. */
  keep: (latex: string) => string;
  /** Keys pressed before the box was ready; they belong to the equation. */
  typedEarly: string[];
  /** Writes a new version into the document. */
  onChange: (source: string) => void;
  onClose: () => void;
  onEditCode: () => void;
  /** Moves the equation to its own line, or back into the text. Null if it cannot move. */
  move: { label: string; run: () => void } | null;
}

/** Creates the box. CodeMirror calls this when it shows it. */
export function createFormulaEditor(
  view: EditorView,
  {
    latex,
    source,
    macros,
    keep,
    typedEarly,
    onChange,
    onClose,
    onEditCode,
    move,
  }: FormulaEditorOptions,
): TooltipView {
  const dom = document.createElement('div');
  dom.className = 'formula-editor';

  const field = new MathfieldElement();
  field.setAttribute('aria-label', 'Equation');
  dom.append(field);

  const button = (label: string, onClick: () => void) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', onClick);
    return element;
  };
  const buttons = document.createElement('div');
  buttons.className = 'formula-editor-buttons';
  if (move) {
    buttons.append(
      button(move.label, () => {
        write();
        move.run();
      }),
    );
  }
  buttons.append(
    button('Edit as code', () => {
      write();
      onEditCode();
    }),
    button('Done', () => close()),
  );
  dom.append(buttons);

  const read = () => toStandardLatex(unwrapFormula(field.getValue('latex')));
  let before = '';
  // In a matrix or a system of equations, Enter adds a row.
  const isMultiLine = latex.includes('\\begin{');
  const closes = (key: string) => key === 'Escape' || (key === 'Enter' && !isMultiLine);

  const write = () => {
    const after = read();
    if (after === before) {
      onChange(source); // nothing changed, or every change was taken back
      return;
    }
    const merged = mergeFormula(source === EMPTY_FORMULA ? '' : source, before, after);
    // LaTeX does not allow an empty line inside an equation.
    onChange(
      keep(merged)
        .replace(/\n[ \t]*(?=\n)/g, '')
        .trim() || EMPTY_FORMULA,
    );
  };
  field.addEventListener('input', write);
  // MathLive reports a change a moment later, so the last one may still be missing.
  const close = () => {
    write();
    onClose();
  };
  // MathLive takes the focus a moment after it is asked to. Keys pressed until then wait.
  let isReady = false;
  const start = () => {
    if (isReady || !field.isConnected) return;
    isReady = true;
    for (const key of typedEarly.splice(0)) {
      if (key.length === 1) {
        field.executeCommand(['typedText', key, { simulateKeystroke: true }]);
      } else if (key === 'Backspace') field.executeCommand('deleteBackward');
      else if (closes(key)) {
        close();
        return;
      }
    }
  };
  // Not at once, because MathLive itself still handles this event.
  field.addEventListener('focus', () => setTimeout(start));
  field.addEventListener(
    'keydown',
    (event) => {
      if (!isReady && !event.ctrlKey && !event.altKey && !event.metaKey) {
        typedEarly.push(event.key);
        event.preventDefault();
        event.stopPropagation();
      } else if (closes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    },
    { capture: true },
  );

  return {
    dom,
    mount: () => {
      // These settings only work once the field is part of the page.
      field.menuItems = [];
      field.macros = { ...field.macros, ...macros };
      const shortcuts = { ...field.inlineShortcuts };
      for (const name of UNWANTED_SHORTCUTS) delete shortcuts[name];
      field.inlineShortcuts = shortcuts;
      field.setValue(latex, { silenceNotifications: true });
      before = read();
      field.focus();
      view.requestMeasure();
    },
    destroy: () => {
      // The on-screen keyboard belongs to the page and would stay open.
      window.mathVirtualKeyboard.hide();
    },
  };
}
