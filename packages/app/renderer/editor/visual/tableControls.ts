/**
 * The bar above a selected table: its rows, its columns, its heading and the code.
 */

import type { EditorView, TooltipView } from '@codemirror/view';
import {
  columnAlignment,
  hasHeading,
  type ColumnAlignment,
  type TableNode,
} from '@reda/core/browser';
import { barButton, controlBar } from './controlBar.ts';
import type { CellPlace } from './tableWidget.ts';

export type TableAction =
  | 'row-above'
  | 'row-below'
  | 'row-up'
  | 'row-down'
  | 'row-remove'
  | 'column-left'
  | 'column-right'
  | 'column-back'
  | 'column-forward'
  | 'column-remove'
  | 'heading'
  | 'long'
  | 'code'
  | 'remove'
  | `align-${ColumnAlignment}`;

export interface TableControlsOptions {
  /** Returns the selected table as it is now, or null if it is gone. */
  table: () => TableNode | null;
  cell: () => CellPlace | null;
  /** Whether the table may continue on the next page, or already does. */
  canChangeLength: (table: TableNode) => boolean;
  onAction: (action: TableAction) => void;
  onClose: () => void;
}

/** Name, short label and explanation of every button, by line. */
const LINES: readonly (readonly [string, readonly (readonly [TableAction, string, string])[]])[] = [
  [
    'Row',
    [
      ['row-above', '+ Above', 'Add a row above'],
      ['row-below', '+ Below', 'Add a row below'],
      ['row-up', '↑', 'Move the row up'],
      ['row-down', '↓', 'Move the row down'],
      ['row-remove', 'Remove', 'Remove the row'],
    ],
  ],
  [
    'Column',
    [
      ['column-left', '+ Left', 'Add a column on the left'],
      ['column-right', '+ Right', 'Add a column on the right'],
      ['column-back', '←', 'Move the column to the left'],
      ['column-forward', '→', 'Move the column to the right'],
      ['column-remove', 'Remove', 'Remove the column'],
      ['align-l', 'Left', 'Align the column to the left'],
      ['align-c', 'Center', 'Center the column'],
      ['align-r', 'Right', 'Align the column to the right'],
    ],
  ],
  [
    'Table',
    [
      ['heading', 'Heading row', 'Put a line below the first row'],
      ['long', 'Several pages', 'Let the table continue on the next page'],
      ['code', 'Edit code', 'Show the LaTeX code of the table'],
      ['remove', 'Delete', 'Delete the table'],
    ],
  ],
];

/** Creates the bar. CodeMirror calls this when it shows it. */
export function createTableControls(view: EditorView, options: TableControlsOptions): TooltipView {
  const { table, cell, canChangeLength, onAction, onClose } = options;
  const dom = document.createElement('div');
  dom.className = 'figure-controls table-controls';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Table');

  const buttons = new Map<TableAction, HTMLButtonElement>();
  for (const [name, actions] of LINES) {
    const line = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = name;
    line.append(label);
    for (const [action, text, title] of actions) {
      const button = barButton(text, title, () => onAction(action));
      button.setAttribute('aria-label', title);
      buttons.set(action, button);
      line.append(button);
    }
    dom.append(line);
  }

  /** Shows what is possible for the open cell. */
  const show = () => {
    const node = table();
    if (!node) return;
    const { rows, columns, repeated } = node.grid;
    const place = cell();
    const isPossible: Partial<Record<TableAction, boolean>> = {
      'row-up': place !== null && place.row > 0,
      'row-down': place !== null && place.row < rows.length - 1,
      'row-remove': place !== null && rows.length > (repeated ? 2 : 1),
      'column-back': place !== null && place.column > 0,
      'column-forward': place !== null && place.column < columns.length - 1,
      'column-remove': place !== null && columns.length > 1,
      heading: rows.length > 1 && !repeated,
      long: canChangeLength(node),
      code: true,
      remove: true,
    };
    const align = place && columnAlignment(node.grid, place.column);
    const pressed: Partial<Record<TableAction, boolean>> = {
      heading: hasHeading(node.grid),
      long: node.isLong,
      'align-l': align === 'l',
      'align-c': align === 'c',
      'align-r': align === 'r',
    };
    for (const [action, button] of buttons) {
      button.disabled = !(isPossible[action] ?? place !== null);
      const isPressed = pressed[action];
      if (isPressed !== undefined) button.setAttribute('aria-pressed', String(isPressed));
    }
  };
  show();

  dom.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  });

  const bar = controlBar(view, dom, {
    target: '.v-picked table',
    avoidsTarget: true,
    onClose,
    onDocumentChange: show,
  });
  // The bar also changes when another cell is opened.
  return { ...bar, update: show };
}
