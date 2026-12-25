/**
 * The grid of a table in the visual view. Its caption is normal text of the editor.
 *
 * One cell at a time is open. It is a real input field, so that selecting, correcting and
 * accents work as everywhere else. What is typed goes into the document at once.
 */

import { Facet } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import { plainCell, writeCell, type DocumentFonts, type Macro } from '@reda/core/browser';
import { drawInline } from './inlineDrawing.ts';

export interface CellPlace {
  row: number;
  column: number;
}

/** What the grid asks the visual view to do. The element says which table it is. */
export interface TableHost {
  openCell: (view: EditorView, element: HTMLElement, cell: CellPlace) => void;
  /** Returns false if the code would break the table, so that it was not written. */
  write: (view: EditorView, element: HTMLElement, cell: CellPlace, code: string) => boolean;
  /** Returns true if the key was handled. */
  key: (view: EditorView, element: HTMLElement, cell: CellPlace, event: KeyboardEvent) => boolean;
  /** Returns true if the text was several cells. */
  paste: (view: EditorView, element: HTMLElement, cell: CellPlace, text: string) => boolean;
  addCaption: (view: EditorView, element: HTMLElement) => void;
  close: (view: EditorView) => void;
}

export const tableHost = Facet.define<TableHost, TableHost | null>({
  combine: ([host]) => host ?? null,
});

/** How strong a line of the table is. */
export type Line = 'none' | 'thin' | 'thick';

/** Everything that decides how the grid looks. */
export interface TableLook {
  /** Which table of the document this is, to find its element again. */
  index: number;
  columns: { align: 'left' | 'center' | 'right'; isWide: boolean }[];
  /** Whether there is a line before each column, and after the last one. */
  borders: boolean[];
  /** The code of every cell. */
  rows: string[][];
  /** The line above each row, and below the last one. */
  lines: Line[];
  /** The open cell, or null. */
  cell: CellPlace | null;
  isPicked: boolean;
  isCentered: boolean;
  isLong: boolean;
  hasCaption: boolean;
  macros: Record<string, Macro>;
  /** Which characters the document can print; the others are written as commands. */
  fonts: DocumentFonts;
}

/** What an element shows now, to change only the cells that are different. */
interface Shown {
  view: EditorView;
  shape: string;
  macros: string;
  cells: { element: HTMLTableCellElement; code: string | null }[][];
  open: { cell: string; input: HTMLInputElement; isCode: boolean; code: string } | null;
}

export class TableWidget extends WidgetType {
  readonly #look: TableLook;
  readonly #key: string;
  static readonly #shown = new WeakMap<HTMLElement, Shown>();
  /** The elements on the page, for estimatedHeight. */
  static readonly #elements = new Map<number, HTMLElement>();

  constructor(look: TableLook) {
    super();
    this.#look = look;
    this.#key = JSON.stringify(look);
  }

  override eq(other: TableWidget): boolean {
    return other.#key === this.#key;
  }

  /** The height that the table has now, so that the text does not jump; see FigureWidget. */
  override get estimatedHeight(): number {
    return (
      TableWidget.#elements.get(this.#look.index)?.offsetHeight || (this.#look.rows.length + 1) * 30
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = document.createElement('div');
    this.#show(element, view);
    return element;
  }

  /** Changes the element instead of replacing it, so the open field keeps its cursor. */
  override updateDOM(element: HTMLElement, view: EditorView): boolean {
    if (!element.classList.contains('v-table')) return false;
    this.#show(element, view);
    view.requestMeasure();
    return true;
  }

  override destroy(element: HTMLElement): void {
    for (const [index, shown] of TableWidget.#elements) {
      if (shown === element) TableWidget.#elements.delete(index);
    }
  }

  /** The grid handles its own clicks and keys. */
  override ignoreEvent(): boolean {
    return true;
  }

  #show(element: HTMLElement, view: EditorView): void {
    const { index, rows, cell, macros } = this.#look;
    TableWidget.#elements.set(index, element);
    element.className = 'v-table';
    element.classList.toggle('v-center', this.#look.isCentered);
    element.classList.toggle('v-picked', this.#look.isPicked);

    const shape = JSON.stringify([
      this.#look.columns,
      this.#look.borders,
      this.#look.lines,
      this.#look.hasCaption,
      this.#look.isLong,
    ]);
    const macroKey = JSON.stringify(macros);
    let shown = TableWidget.#shown.get(element);
    if (shown?.shape !== shape || shown.macros !== macroKey) {
      shown = { view, shape, macros: macroKey, cells: this.#build(element, view), open: null };
      TableWidget.#shown.set(element, shown);
    }

    const openKey = cell && `${cell.row},${cell.column}`;
    if (shown.open && shown.open.cell !== openKey) {
      const [row, column] = shown.open.cell.split(',').map(Number) as [number, number];
      const before = shown.cells[row]?.[column];
      if (before) before.code = null;
      shown.open = null;
    }
    rows.forEach((codes, row) =>
      codes.forEach((code, column) => {
        const place = shown.cells[row]![column]!;
        if (cell?.row === row && cell.column === column) {
          this.#showField(element, shown, place.element, cell, code);
          place.code = code;
        } else if (place.code !== code) {
          place.element.className = '';
          place.element.replaceChildren(drawInline(code, macros));
          place.code = code;
        }
      }),
    );
  }

  /** Creates the empty grid. */
  #build(element: HTMLElement, view: EditorView): Shown['cells'] {
    const { rows, columns, borders, lines, hasCaption, isLong } = this.#look;
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Table');
    const cells = rows.map((codes, row) => {
      const line = table.insertRow();
      line.dataset['above'] = lines[row]!;
      if (row === rows.length - 1) line.dataset['below'] = lines[rows.length]!;
      return codes.map((_, column) => {
        const cell = line.insertCell();
        cell.style.textAlign = columns[column]!.align;
        cell.classList.toggle('v-wide', columns[column]!.isWide);
        cell.dataset['left'] = String(borders[column]);
        if (column === columns.length - 1) cell.dataset['right'] = String(borders[column + 1]);
        return { element: cell, code: null };
      });
    });
    const frame = document.createElement('div');
    frame.className = 'v-table-frame';
    frame.append(table);
    element.replaceChildren(frame);

    const host = () => view.state.facet(tableHost);
    frame.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      const cell = event.target instanceof Element ? event.target.closest('td') : null;
      if (!cell) host()?.close(view);
      else {
        const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
        host()?.openCell(view, element, { row, column: cell.cellIndex });
      }
    });
    if (isLong) {
      const note = document.createElement('div');
      note.className = 'v-table-note';
      note.textContent = 'Continues on the next page if it is long';
      element.append(note);
    }
    if (!hasCaption) {
      const line = document.createElement('div');
      line.className = 'v-add-caption';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'v-button';
      button.textContent = 'Add caption';
      button.addEventListener('click', () => host()?.addCaption(view, element));
      line.append(button);
      element.append(line);
    }
    return cells;
  }

  /** Shows the field in the open cell. What the user is typing stays as it is. */
  #showField(
    element: HTMLElement,
    shown: Shown,
    place: HTMLTableCellElement,
    cell: CellPlace,
    code: string,
  ): void {
    const { open, view } = shown;
    const { fonts } = this.#look;
    if (open) {
      const isTyped = writeCell(open.input.value, open.isCode, fonts) === code;
      // Something else has changed the cell, for example undo.
      if (open.code !== code && !isTyped) {
        const plain = plainCell(code, fonts);
        open.isCode = plain === null;
        open.input.value = plain ?? code;
        open.input.classList.toggle('v-cell-code', open.isCode);
      }
      open.code = code;
      return;
    }
    const plain = plainCell(code, fonts);
    const input = document.createElement('input');
    input.type = 'text';
    input.value = plain ?? code;
    input.spellcheck = false;
    input.style.textAlign = place.style.textAlign;
    input.setAttribute('aria-label', `Row ${cell.row + 1}, column ${cell.column + 1}`);
    input.classList.toggle('v-cell-code', plain === null);
    const state = { cell: `${cell.row},${cell.column}`, input, isCode: plain === null, code };
    shown.open = state;
    place.className = 'v-cell-open';
    place.replaceChildren(input);

    const host = () => view.state.facet(tableHost);
    input.addEventListener('input', (event) => {
      // Accents and Asian letters arrive in steps; the last one brings the finished text.
      if ((event as InputEvent).isComposing) return;
      const written = writeCell(input.value, state.isCode, fonts);
      const isWritten = host()?.write(view, element, cell, written) ?? false;
      input.setAttribute('aria-invalid', String(!isWritten));
      input.title = isWritten ? '' : 'Not in the document yet: a bracket is missing.';
    });
    input.addEventListener('compositionend', () => input.dispatchEvent(new InputEvent('input')));
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || !host()?.key(view, element, cell, event)) return;
      event.preventDefault();
      event.stopPropagation();
    });
    input.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (host()?.paste(view, element, cell, text)) event.preventDefault();
    });
    // The element can still be on its way into the page.
    queueMicrotask(() => {
      if (shown.open !== state) return;
      input.focus({ preventScroll: true });
      input.select();
      input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }
}
