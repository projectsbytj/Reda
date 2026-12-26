/** The bar above a selected card with program code: which lines, another file, and the code. */

import { redo, undo } from '@codemirror/commands';
import type { EditorView, TooltipView } from '@codemirror/view';
import {
  CODE_ENDINGS,
  listingFile,
  listingLines,
  TEXT_ENDINGS,
  type LineRange,
  type ListingNode,
} from '@reda/core/browser';
import { barButton, controlBar } from './controlBar.ts';
import { readLines } from './listingLines.ts';
import { listingHost } from './listingWidget.ts';

/** The files that the user can choose, for the window that chooses a file. */
export const CODE_FILES = [...CODE_ENDINGS, ...TEXT_ENDINGS]
  .map((ending) => `.${ending}`)
  .join(',');

export interface ListingControlsOptions {
  /** Returns the selected listing as it is now, or null if it is gone. */
  listing: () => ListingNode | null;
  /** Null shows all lines. */
  onLines: (lines: LineRange | null) => void;
  onReplace: () => void;
  onEditCode: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Creates the bar. CodeMirror calls this when it shows it. */
export function createListingControls(
  view: EditorView,
  options: ListingControlsOptions,
): TooltipView {
  const { listing, onLines, onReplace, onEditCode, onRemove, onClose } = options;
  const host = view.state.facet(listingHost);
  const dom = document.createElement('div');
  dom.className = 'figure-controls';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Program code');

  const all = barButton('All lines', 'Show the whole file', () => onLines(null));
  const field = (label: string) => {
    const element = document.createElement('input');
    element.type = 'text';
    element.inputMode = 'numeric';
    element.className = 'listing-line';
    element.setAttribute('aria-label', label);
    element.title = 'The PDF has the same line numbers as the file';
    element.addEventListener('focus', () => element.select());
    element.addEventListener('change', () => useFields());
    return element;
  };
  const from = field('First line');
  const to = field('Last line');
  const word = (text: string) => {
    const element = document.createElement('span');
    element.className = 'figure-part-name';
    element.textContent = text;
    return element;
  };

  /** The path and the lines that the listing shows now. */
  const now = () => {
    const node = listing();
    return (
      node && { path: listingFile(view.state.doc.toString(), node), lines: listingLines(node) }
    );
  };
  const lineCount = () => {
    const shown = now();
    const code = shown && host?.files.get(shown.path, shown.lines);
    return code?.status === 'found' ? code.lineCount : null;
  };
  /** Uses the typed numbers. Anything else is taken back. */
  const useFields = () => {
    const lines = readLines(from.value, to.value, lineCount());
    if (lines !== undefined) onLines(lines);
    show();
  };

  /** The numbers that `show` wrote last, to see whether the user has typed others. */
  let written = '';
  const typed = () => `${from.value}-${to.value}`;
  /** Shows the values of the listing. */
  const show = () => {
    const shown = now();
    if (!shown) return;
    const { lines } = shown;
    all.setAttribute('aria-pressed', String(lines === null));
    from.value = String(lines?.first ?? 1);
    to.value = String(lines?.last ?? lineCount() ?? '');
    written = typed();
  };

  dom.append(
    all,
    word('Lines'),
    from,
    word('to'),
    to,
    barButton('Replace file', 'Choose another file; the caption stays', onReplace),
    barButton('Show in folder', 'Open the folder with the file, to edit it', () => {
      const shown = now();
      if (shown) host?.showInFolder(shown.path);
    }),
    barButton('Edit code', 'Show the LaTeX code of the listing', onEditCode),
    barButton('Remove', 'Take it out of the document. The file stays in the project', onRemove),
  );
  show();

  dom.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const isField = event.target instanceof HTMLInputElement;
    // The focus stays in a field after its number is used. Undo then belongs to the document.
    const isTyping = isField && typed() !== written;
    const isShortcut = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (key === 'escape') {
      show(); // also takes back a number that was only half typed
      onClose();
    } else if (key === 'enter' && isField) useFields();
    else if (isShortcut && (key === 'z' || key === 'y') && !isTyping) {
      (key === 'y' || event.shiftKey ? redo : undo)(view);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });

  /** The number of lines is only known when the file was read, and it can change. */
  let watched: { key: string; stop: () => void } | null = null;
  const watch = () => {
    const shown = now();
    const key = JSON.stringify(shown);
    if (!shown || !host || watched?.key === key) return;
    watched?.stop();
    const stop = host.files.watch(shown.path, shown.lines, () => {
      if (!dom.contains(document.activeElement)) show();
    });
    watched = { key, stop };
  };
  watch();
  return controlBar(view, dom, {
    target: '.v-picked .v-listing-card',
    onClose,
    onDocumentChange: () => {
      watch();
      show();
    },
    onDestroy: () => watched?.stop(),
  });
}
