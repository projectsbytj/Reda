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
  /** Writes a new version into the document. */
  onChange: (source: string) => void;
  onClose: () => void;
  onEditCode: () => void;
}

/** Creates the box. CodeMirror calls this when it shows it. */
export function createFormulaEditor(
  view: EditorView,
  { latex, source, macros, onChange, onClose, onEditCode }: FormulaEditorOptions,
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
  buttons.append(button('Edit as code', onEditCode), button('Done', onClose));
  dom.append(buttons);

  const read = () => toStandardLatex(unwrapFormula(field.getValue('latex')));
  let before = '';

  field.addEventListener('input', () => {
    const merged = mergeFormula(source === EMPTY_FORMULA ? '' : source, before, read());
    // LaTeX does not allow an empty line inside an equation.
    onChange(merged.replace(/\n[ \t]*(?=\n)/g, '').trim() || EMPTY_FORMULA);
  });
  field.addEventListener(
    'keydown',
    (event) => {
      // In a matrix or a system of equations, Enter adds a row.
      const isMultiLine = latex.includes('\\begin{');
      if (event.key === 'Escape' || (event.key === 'Enter' && !isMultiLine)) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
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
