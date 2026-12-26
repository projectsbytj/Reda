/**
 * Shows where an image will go while it is dragged over a figure: in place of a picture, or
 * beside it.
 */

import { EditorView } from '@codemirror/view';

export interface DropPlace {
  /** The figure on the page. */
  element: HTMLElement;
  /** The part of the figure; 0 if it has only one image. */
  part: number;
  side: 'left' | 'right' | 'middle';
}

/** The part of a picture at each side where a dropped image goes beside it. */
const EDGE = 0.25;

/** The distance of a point to a box, 0 inside it. */
const distance = (box: DOMRect, x: number, y: number) =>
  Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));

/** Finds the place in a figure under the mouse, or null if there is no figure. */
export function dropPlaceAt(view: EditorView, event: DragEvent): DropPlace | null {
  const element =
    event.target instanceof Element ? event.target.closest<HTMLElement>('.v-figure') : null;
  if (!element || !view.contentDOM.contains(element)) return null;
  const { clientX: x, clientY: y } = event;
  const boxes = [...element.querySelectorAll('.v-picture')].map((picture) => ({
    box: picture.getBoundingClientRect(),
    part: Number(picture.closest<HTMLElement>('.v-part')?.dataset['part'] ?? 0),
  }));
  const [nearest] = boxes.sort((a, b) => distance(a.box, x, y) - distance(b.box, x, y));
  if (!nearest) return null;
  const { box, part } = nearest;
  // The empty space beside a small picture counts as its edge.
  const position = (x - box.left) / (box.width || 1);
  const side = position < EDGE ? 'left' : position > 1 - EDGE ? 'right' : 'middle';
  return { element, part, side };
}

/** Whether something that is dragged can be an image. Its name is only known after the drop. */
const canBeImage = ({ dataTransfer }: DragEvent) =>
  [...(dataTransfer?.items ?? [])].some(
    ({ kind, type }) =>
      kind === 'file' && (type.startsWith('image/') || type === 'application/pdf'),
  );

function removeMark(view: EditorView): void {
  view.dom.querySelector('.v-drop-mark')?.remove();
}

/** Marks the place while an image is dragged over a figure. */
export const dropMark = EditorView.domEventHandlers({
  dragover(event, view) {
    const place = canBeImage(event) ? dropPlaceAt(view, event) : null;
    if (!place) {
      removeMark(view);
      return false;
    }
    // This also tells the browser that a drop works here.
    event.preventDefault();
    const { element, part, side } = place;
    const picture =
      element.querySelector(`.v-part[data-part="${part}"] .v-picture`) ??
      element.querySelector('.v-picture')!;
    const mark =
      element.querySelector<HTMLElement>(':scope > .v-drop-mark') ?? document.createElement('div');
    if (!mark.isConnected) {
      removeMark(view);
      element.append(mark);
    }
    mark.className = `v-drop-mark v-drop-${side}`;
    mark.textContent = side === 'middle' ? 'Replace this image' : 'Put beside it';
    const outer = element.getBoundingClientRect();
    const box = picture.getBoundingClientRect();
    const width = side === 'middle' ? box.width : Math.max(box.width * EDGE, 40);
    // The strip is on the edge of the picture, where the mouse is.
    const left = side === 'right' ? box.right - width : box.left;
    Object.assign(mark.style, {
      left: `${left - outer.left}px`,
      top: `${box.top - outer.top}px`,
      width: `${width}px`,
      height: `${box.height}px`,
    });
    return true;
  },
  dragleave(event, view) {
    // The mouse also leaves an element when it goes to one inside it.
    if (!(event.relatedTarget instanceof Node && view.dom.contains(event.relatedTarget))) {
      removeMark(view);
    }
    return false;
  },
  drop(_event, view) {
    removeMark(view);
    return false;
  },
});
