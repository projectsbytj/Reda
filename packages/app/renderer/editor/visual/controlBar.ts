/**
 * What the bars of a selected picture and a selected table have in common: where they are
 * and when they close.
 */

import type { EditorView, TooltipView } from '@codemirror/view';

/** Space between the bar and what it belongs to, in CSS pixels. */
const GAP = 6;

export interface ControlBarOptions {
  /** CSS selector of the element that the bar belongs to. */
  target: string;
  /** True to go below the element rather than cover it. */
  avoidsTarget?: boolean;
  onClose: () => void;
  onDocumentChange: () => void;
  onDestroy?: () => void;
}

/** Turns an element into a bar above another one. */
export function controlBar(
  view: EditorView,
  dom: HTMLElement,
  options: ControlBarOptions,
): TooltipView {
  const { target, avoidsTarget = false, onClose, onDocumentChange, onDestroy } = options;
  // Clicking a button must not take the focus, so that keys still go to the picture or cell.
  dom.addEventListener('mousedown', (event) => {
    if (event.target instanceof HTMLButtonElement) event.preventDefault();
  });
  /** A click anywhere outside the editor closes the bar too. */
  const onOutside = (event: PointerEvent) => {
    const target = event.target as Element;
    // The button for a note is about the open cell.
    if (!view.dom.contains(target) && !target.closest('[data-keeps-picked]')) onClose();
  };
  document.addEventListener('pointerdown', onOutside);

  return {
    dom,
    resize: false,
    update: ({ docChanged }) => {
      if (docChanged) onDocumentChange();
    },
    destroy: () => {
      onDestroy?.();
      document.removeEventListener('pointerdown', onOutside);
    },
    // CodeMirror would put it beside the text; it belongs above the middle of the element.
    getCoords: () => {
      const area = view.scrollDOM.getBoundingClientRect();
      dom.style.maxWidth = `${area.width - 2 * GAP}px`;
      const box = (
        view.contentDOM.querySelector(target) ?? view.contentDOM
      ).getBoundingClientRect();
      const { width, height } = dom.getBoundingClientRect();
      const left = (box.left + box.right - width) / 2;
      const highest = area.top + height + GAP;
      const lowest = box.bottom + 2 * GAP + height;
      // When the top of the element is not visible, the bar covers its visible part.
      let top = Math.max(box.top - GAP, highest);
      if (avoidsTarget && box.top - GAP < highest && lowest <= area.bottom) top = lowest;
      return {
        left: Math.max(area.left + GAP, Math.min(left, area.right - width - GAP)),
        right: box.right,
        top,
        bottom: Math.max(box.bottom, box.top),
      };
    },
  };
}

/** Creates a button of a bar. */
export function barButton(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.title = title;
  element.addEventListener('click', onClick);
  return element;
}
