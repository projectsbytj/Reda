/**
 * A real input field in the drawn part of the visual view, for the cell of a table or the
 * caption of a part of a figure. Selecting, correcting and accents work as everywhere else, and
 * what is typed goes into the document at once.
 */

import { plainCell, writeCell, type DocumentFonts } from '@reda/core/browser';

export interface TextFieldOptions {
  /** What a screen reader says. */
  label: string;
  fonts: DocumentFonts;
  /** Writes code into the document. Returns false if it would break something there. */
  onWrite: (code: string) => boolean;
  /** Returns true if the key was handled. */
  onKey: (event: KeyboardEvent) => boolean;
}

export interface TextField {
  input: HTMLInputElement | HTMLTextAreaElement;
  /** Shows the code in the document. What the user is typing stays as it is. */
  show: (code: string) => void;
  /** Puts the cursor in the field, if it is still wanted when the page is ready. */
  focus: (isWanted: () => boolean) => void;
}

/**
 * Creates a field.
 *
 * @param code What is in the document now. The field shows plain text if it can.
 */
export function createTextField(
  input: HTMLInputElement | HTMLTextAreaElement,
  code: string,
  { label, fonts, onWrite, onKey }: TextFieldOptions,
): TextField {
  let isCode = false;
  let shown = code;
  const fill = (text: string) => {
    const plain = plainCell(text, fonts);
    isCode = plain === null;
    input.value = plain ?? text;
    input.classList.toggle('v-cell-code', isCode);
  };
  fill(code);
  input.spellcheck = false;
  input.setAttribute('aria-label', label);

  input.addEventListener('input', (event) => {
    // Accents and Asian letters arrive in steps; the last one brings the finished text.
    if ((event as InputEvent).isComposing) return;
    const isWritten = onWrite(writeCell(input.value, isCode, fonts));
    input.setAttribute('aria-invalid', String(!isWritten));
    input.title = isWritten ? '' : 'Not in the document yet: a bracket is missing.';
  });
  input.addEventListener('compositionend', () => input.dispatchEvent(new InputEvent('input')));
  input.addEventListener('keydown', (event) => {
    const key = event as KeyboardEvent;
    if (key.isComposing || !onKey(key)) return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    input,
    show(text) {
      const isTyped = writeCell(input.value, isCode, fonts) === text;
      // Something else has changed the document, for example undo.
      if (shown !== text && !isTyped) fill(text);
      shown = text;
    },
    focus(isWanted) {
      // The element can still be on its way into the page.
      queueMicrotask(() => {
        if (!isWanted()) return;
        input.focus({ preventScroll: true });
        input.select();
        input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    },
  };
}
