/**
 * What happens in a selected table: writing in cells, keys, and the buttons of its bar.
 */

import { isolateHistory } from '@codemirror/commands';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import type { StateEffect } from '@codemirror/state';
import {
  addTableCaption,
  alignColumn,
  canChangeLength,
  fillCells,
  hasHeading,
  insertColumn,
  insertRow,
  keepCharacters,
  moveColumn,
  moveRow,
  parseCells,
  removeColumn,
  removeFigure,
  removeRow,
  scanLatex,
  setCell,
  setHeadingRow,
  setLong,
  type ColumnAlignment,
  type DocumentFonts,
  type LatexNode,
  type Range,
  type TableNode,
  type TextEdit,
} from '@reda/core/browser';
import { createTableControls, type TableAction } from './tableControls.ts';
import type { CellPlace, TableHost } from './tableWidget.ts';

/** What this file needs from the visual view. */
export interface TableEditingOptions {
  nodes: (view: EditorView) => LatexNode[];
  tableOf: (view: EditorView, element: HTMLElement) => TableNode | null;
  picked: (view: EditorView) => { table: TableNode; cell: CellPlace | null } | null;
  /** Selects a table, and opens one of its cells. */
  pick: (table: TableNode, cell: CellPlace | null) => StateEffect<unknown>;
  unpick: (view: EditorView) => void;
  toTransaction: (edit: TextEdit, userEvent: string) => object;
  ruled: () => object;
  showCode: (view: EditorView, range: Range) => void;
  /** Which characters the document can print. */
  fonts: (view: EditorView) => DocumentFonts;
  /** Puts the cursor in the text before or after a table. */
  leave: (view: EditorView, table: TableNode, direction: 'up' | 'down') => void;
}

export function tableEditing(options: TableEditingOptions) {
  const { nodes, tableOf, picked, pick, unpick, toTransaction, showCode, leave } = options;

  const open = (view: EditorView, table: TableNode, cell: CellPlace) =>
    view.dispatch({
      selection: { anchor: table.caption?.to ?? table.to },
      effects: pick(table, cell),
    });

  /** Applies a change as one step for undo, and opens a cell of the changed table. */
  const change = (view: EditorView, edit: TextEdit | null, cell: CellPlace | null) => {
    const now = picked(view);
    if (!edit || !now) return;
    // A package can be loaded above the table, so it is found again by its place.
    const from = view.state.changes(edit.changes).mapPos(now.table.from, -1);
    view.dispatch({
      ...toTransaction(edit, 'input.table'),
      annotations: [options.ruled(), isolateHistory.of('full')] as never,
      effects: pick({ ...now.table, from }, cell),
      scrollIntoView: false,
    });
  };

  const goTo = (view: EditorView, table: TableNode, { row, column }: CellPlace) => {
    const { rows, columns } = table.grid;
    if (row < 0) leave(view, table, 'up');
    else if (row >= rows.length) leave(view, table, 'down');
    else if (column >= 0 && column < columns.length) open(view, table, { row, column });
  };

  const host: TableHost = {
    openCell(view, element, cell) {
      const table = tableOf(view, element);
      if (table) open(view, table, cell);
    },

    write(view, element, { row, column }, code) {
      const table = tableOf(view, element);
      if (!table) return false;
      const text = view.state.doc.toString();
      const edit = setCell(text, table, row, column, code);
      if (!edit) return true;
      // Half a command, such as "\textbf{", would take the rest of the table with it.
      let after = text.slice(table.from, table.to);
      for (const { from, to, insert } of edit.changes.toReversed()) {
        after = after.slice(0, from - table.from) + insert + after.slice(to - table.from);
      }
      const [result] = scanLatex(after);
      const isIntact =
        result?.kind === 'table' &&
        result.to === after.length &&
        result.grid.rows.length === table.grid.rows.length;
      if (!isIntact) return false;
      view.dispatch({ ...toTransaction(edit, 'input.type'), scrollIntoView: false });
      return true;
    },

    key(view, element, cell, event) {
      const table = tableOf(view, element);
      if (!table) return false;
      const { row, column } = cell;
      const { rows, columns } = table.grid;
      const input = event.target as HTMLInputElement;
      if (event.ctrlKey || event.metaKey) {
        // The field has shortcuts for its own text. All others belong to the editor.
        if (!event.altKey && 'acvxbi'.includes(event.key.toLowerCase())) return false;
        return runScopeHandlers(view, event, 'editor');
      }
      if (event.altKey) return false;
      const isAtStart = input.selectionStart === 0 && input.selectionEnd === 0;
      const isAtEnd =
        input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
      switch (event.key) {
        case 'Escape':
          unpick(view);
          return true;
        case 'Tab': {
          const next = row * columns.length + column + (event.shiftKey ? -1 : 1);
          if (next < 0) return true;
          const place = { row: Math.floor(next / columns.length), column: next % columns.length };
          if (place.row < rows.length) open(view, table, place);
          else change(view, insertRow(view.state.doc.toString(), table, rows.length), place);
          return true;
        }
        case 'Enter':
        case 'ArrowDown':
          goTo(view, table, { row: row + 1, column });
          return true;
        case 'ArrowUp':
          goTo(view, table, { row: row - 1, column });
          return true;
        case 'ArrowLeft':
          if (!isAtStart || column === 0) return false;
          goTo(view, table, { row, column: column - 1 });
          return true;
        case 'ArrowRight':
          if (!isAtEnd || column === columns.length - 1) return false;
          goTo(view, table, { row, column: column + 1 });
          return true;
        default:
          return false;
      }
    },

    paste(view, element, { row, column }, copied) {
      const table = tableOf(view, element);
      const cells = table && parseCells(copied);
      if (!cells) return false;
      const text = view.state.doc.toString();
      const filled = fillCells(text, table, row, column, cells);
      change(view, keepCharacters(text, filled, options.fonts(view)), {
        row: row + cells.length - 1,
        column: column + cells[0]!.length - 1,
      });
      return true;
    },

    addCaption(view, element) {
      const table = tableOf(view, element);
      if (!table) return;
      view.dispatch(toTransaction(addTableCaption(view.state.doc.toString(), table), 'input'));
      view.focus();
    },

    close: unpick,
  };

  const act = (view: EditorView, action: TableAction) => {
    const now = picked(view);
    if (!now) return;
    const { table, cell } = now;
    const text = view.state.doc.toString();
    if (action === 'code') return showCode(view, table);
    if (action === 'remove') {
      view.dispatch(toTransaction(removeFigure(text, table), 'input.table'));
      view.focus();
      return;
    }
    if (action === 'long') {
      return change(view, setLong(text, nodes(view), table, !table.isLong), cell);
    }
    if (action === 'heading') {
      return change(view, setHeadingRow(text, table, !hasHeading(table.grid)), cell);
    }
    if (!cell) return;
    const { row, column } = cell;
    const lastRow = table.grid.rows.length - 2;
    const lastColumn = table.grid.columns.length - 2;
    switch (action) {
      case 'row-above':
        return change(view, insertRow(text, table, row), cell);
      case 'row-below':
        return change(view, insertRow(text, table, row + 1), { row: row + 1, column });
      case 'row-up':
        return change(view, moveRow(text, table, row, row - 1), { row: row - 1, column });
      case 'row-down':
        return change(view, moveRow(text, table, row, row + 1), { row: row + 1, column });
      case 'row-remove':
        return change(view, removeRow(text, table, row), { row: Math.min(row, lastRow), column });
      case 'column-left':
        return change(view, insertColumn(text, table, column), cell);
      case 'column-right':
        return change(view, insertColumn(text, table, column + 1), { row, column: column + 1 });
      case 'column-back':
        return change(view, moveColumn(text, table, column, column - 1), {
          row,
          column: column - 1,
        });
      case 'column-forward':
        return change(view, moveColumn(text, table, column, column + 1), {
          row,
          column: column + 1,
        });
      case 'column-remove':
        return change(view, removeColumn(text, table, column), {
          row,
          column: Math.min(column, lastColumn),
        });
      default:
        return change(view, alignColumn(table, column, action.at(-1) as ColumnAlignment), cell);
    }
  };

  const controls = (view: EditorView) =>
    createTableControls(view, {
      table: () => picked(view)?.table ?? null,
      cell: () => picked(view)?.cell ?? null,
      canChangeLength: (table) => canChangeLength(view.state.doc.toString(), table),
      onAction: (action) => act(view, action),
      onClose: () => unpick(view),
    });

  return { host, controls };
}
