/**
 * What happens in a figure with several images: writing the captions of its parts, their keys,
 * and what the buttons of the bar change.
 */

import { isolateHistory } from '@codemirror/commands';
import type { StateEffect } from '@codemirror/state';
import { runScopeHandlers, type EditorView } from '@codemirror/view';
import {
  addCaption,
  movePart,
  removePart,
  scanLatex,
  setPartCaption,
  setPartWidth,
  type FigureNode,
  type TextEdit,
} from '@reda/core/browser';
import type { PartsHost } from './partsWidget.ts';
import type { CellPlace } from './tableWidget.ts';

/** The rows of a CellPlace in a figure with parts, whose columns are the parts. */
export const PICTURE_ROW = 0;
export const CAPTION_ROW = 1;

/** What this file needs from the visual view. */
export interface PartsEditingOptions {
  figureOf: (view: EditorView, element: HTMLElement) => FigureNode | null;
  /** Selects a figure, and one of its parts or the caption of it. */
  pick: (view: EditorView, figure: FigureNode, cell: CellPlace) => void;
  /** The same as an effect, for a change of the text. */
  pickEffect: (figure: Pick<FigureNode, 'from'>, cell: CellPlace) => StateEffect<unknown>;
  unpick: (view: EditorView) => void;
  /** Puts the cursor at the end of the shared caption. */
  goToCaption: (view: EditorView, figure: FigureNode) => void;
  toTransaction: (edit: TextEdit, userEvent: string) => object;
  ruled: () => object;
}

export function partsEditing(options: PartsEditingOptions) {
  const { figureOf, pick, pickEffect, unpick, goToCaption, toTransaction, ruled } = options;

  /** Applies a change as one step for undo, and selects a part of the changed figure. */
  const change = (view: EditorView, figure: FigureNode, edit: TextEdit | null, cell: CellPlace) => {
    if (!edit) return;
    // A package can be loaded above the figure, so it is found again by its place.
    const from = view.state.changes(edit.changes).mapPos(figure.from, -1);
    view.dispatch({
      ...toTransaction({ changes: edit.changes }, 'input.figure'),
      annotations: [ruled(), isolateHistory.of('full')] as never,
      effects: pickEffect({ from }, cell),
      scrollIntoView: false,
    });
  };

  const host: PartsHost = {
    write(view, element, part, code) {
      const figure = figureOf(view, element);
      if (!figure) return false;
      const text = view.state.doc.toString();
      const edit = setPartCaption(text, figure, part, code);
      if (!edit) return true;
      // Half a command, such as "\textbf{", would take the rest of the figure with it.
      const { from, to, insert } = edit.changes[0]!;
      const after = text.slice(figure.from, from) + insert + text.slice(to, figure.to);
      const [result] = scanLatex(after);
      const isIntact =
        result?.kind === 'figure' &&
        result.to === after.length &&
        result.parts.length === figure.parts.length;
      if (!isIntact) return false;
      view.dispatch({ ...toTransaction(edit, 'input.type'), scrollIntoView: false });
      return true;
    },

    key(view, element, part, event) {
      const figure = figureOf(view, element);
      if (!figure) return false;
      if (event.ctrlKey || event.metaKey) {
        // The field has shortcuts for its own text. All others belong to the editor.
        if (!event.altKey && 'acvxbi'.includes(event.key.toLowerCase())) return false;
        return runScopeHandlers(view, event, 'editor');
      }
      if (event.altKey) return false;
      switch (event.key) {
        case 'Escape':
          unpick(view);
          return true;
        case 'Enter':
          goToCaption(view, figure);
          return true;
        case 'Tab': {
          // To the next caption, and from the last one to the shared one.
          const step = event.shiftKey ? -1 : 1;
          let next = part + step;
          while (figure.parts[next]?.caption === null) next += step;
          if (figure.parts[next]) pick(view, figure, { row: CAPTION_ROW, column: next });
          else if (step === 1) goToCaption(view, figure);
          return true;
        }
        default:
          return false;
      }
    },
  };

  const picture = (column: number): CellPlace => ({ row: PICTURE_ROW, column });

  return {
    host,
    change,
    setWidth(view: EditorView, figure: FigureNode, part: number, percent: number) {
      const edit = setPartWidth(view.state.doc.toString(), figure, part, percent);
      change(view, figure, edit, picture(part));
    },
    move(view: EditorView, figure: FigureNode, part: number, direction: 'left' | 'right') {
      const edit = movePart(view.state.doc.toString(), figure, part, direction);
      change(view, figure, edit, picture(part + (direction === 'left' ? -1 : 1)));
    },
    remove(view: EditorView, figure: FigureNode, part: number) {
      const edit = removePart(view.state.doc.toString(), figure, part);
      change(view, figure, edit, picture(Math.min(part, figure.parts.length - 2)));
      view.focus();
    },
    addCaption(view: EditorView, figure: FigureNode, part: number) {
      const edit = addCaption(view.state.doc.toString(), figure.parts[part]!);
      change(view, figure, edit, { row: CAPTION_ROW, column: part });
    },
  };
}
