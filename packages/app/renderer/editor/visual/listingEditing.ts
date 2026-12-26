/**
 * What clicks on a card with program code do. visualView.ts owns the selection, so this file gets
 * the functions for it.
 */

import type { EditorView } from '@codemirror/view';
import {
  addListingCaption,
  removeFigure,
  setListingLines,
  type ListingNode,
  type TextEdit,
} from '@reda/core/browser';
import { chooseImage } from './figureControls.ts';
import { CODE_FILES, createListingControls } from './listingControls.ts';
import { listingHost } from './listingWidget.ts';

export interface ListingEditingOptions {
  /** Finds the listing that an element of the page shows. */
  listingOf: (view: EditorView, element: Element) => ListingNode | null;
  picked: (view: EditorView) => ListingNode | null;
  pick: (view: EditorView, listing: ListingNode) => void;
  unpick: (view: EditorView) => void;
  /** Applies a change as one step for undo. */
  change: (view: EditorView, edit: TextEdit | null) => void;
  showCode: (view: EditorView, listing: ListingNode) => void;
}

/** Connects the cards with the rules of @reda/core. */
export function listingEditing(options: ListingEditingOptions) {
  const { listingOf, picked, pick, unpick, change, showCode } = options;

  /** Lets the user choose another file. */
  const replace = (view: EditorView, { from }: ListingNode) =>
    chooseImage(([file]) => view.state.facet(listingHost)?.replaceFile(from, file!), CODE_FILES);

  return {
    /** Creates the controls of the selected card. */
    controls: (view: EditorView) => {
      const run = (action: (node: ListingNode, text: string) => void) => () => {
        const node = picked(view);
        if (node) action(node, view.state.doc.toString());
      };
      return createListingControls(view, {
        listing: () => picked(view),
        onLines: (lines) => run((node, text) => change(view, setListingLines(text, node, lines)))(),
        onReplace: run((node) => replace(view, node)),
        onEditCode: run((node) => showCode(view, node)),
        onRemove: run((node, text) => {
          change(view, removeFigure(text, node));
          view.focus();
        }),
        onClose: () => unpick(view),
      });
    },

    /** Handles a click on a button of a card. Returns false for everything else. */
    click(view: EditorView, target: Element): boolean {
      const button = target.closest('[data-listing-action]');
      const node = button && listingOf(view, button);
      if (!button || !node) return false;
      if (button.getAttribute('data-listing-action') === 'find') replace(view, node);
      else {
        change(view, addListingCaption(view.state.doc.toString(), node));
        view.focus();
      }
      return true;
    },

    /** Selects a card. Returns false if the mouse is not on one. */
    mousedown(view: EditorView, target: Element): boolean {
      const node = target.closest('.v-listing') && listingOf(view, target);
      if (!node) return false;
      // Buttons wait for the complete click.
      if (target.closest('[data-listing-action]')) return true;
      if (target.closest('.v-listing-card')) pick(view, node);
      else view.dispatch({ selection: { anchor: node.caption?.to ?? node.to } });
      return true;
    },
  };
}
