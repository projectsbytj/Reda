/**
 * The button above a selected number: "Make this a value".
 */

import type { EditorState, Extension } from '@codemirror/state';
import { showTooltip } from '@codemirror/view';
import { readDraft, scanLatex, type ValueDraft } from '@reda/core/browser';

/** The selection as a value; see readDraft. */
export function draftOf(state: EditorState, isWanted: boolean): ValueDraft | null {
  const { from, to } = state.selection.main;
  // Checked first, because the text is only read for short selections.
  if (from === to || to - from > 60) return null;
  if (!isWanted && !/\d/.test(state.doc.sliceString(from, to))) return null;
  const text = state.doc.toString();
  return readDraft(text, scanLatex(text), { from, to }, isWanted);
}

/**
 * Shows the button.
 *
 * @param isDocument True when the open file can have values.
 */
export function valueButton(
  isDocument: () => boolean,
  onMake: (draft: ValueDraft) => void,
): Extension {
  return showTooltip.compute(['doc', 'selection'], (state) => {
    const draft = isDocument() ? draftOf(state, false) : null;
    if (!draft) return null;
    return {
      pos: draft.range.from,
      above: true,
      create: () => {
        const dom = document.createElement('button');
        dom.type = 'button';
        dom.className = 'value-button';
        dom.textContent = 'Make this a value';
        dom.title = 'Give this number a name, so that you can change it in one place';
        dom.addEventListener('mousedown', (event) => event.preventDefault());
        dom.addEventListener('click', () => onMake(draft));
        return { dom };
      },
    };
  });
}
