/**
 * Selects text of the PDF with the mouse.
 *
 * The browser's own way is not good enough here: every piece of text has a fixed place, so between
 * the lines and beside them the selection would jump or not start at all. This file finds the
 * letter that is meant and leaves the rest, such as drawing the selection, to the browser.
 */

import { distanceTo, nearestLine, type Box } from '@reda/core/browser';
import type { PageLayers } from './pageLayers.ts';

/** How far the mouse must move before a click becomes a selection, in CSS pixels. */
const THRESHOLD = 3;

/** A page with its text. */
export interface SelectablePage {
  element: HTMLElement;
  layers: PageLayers | null;
}

/** A place between two letters. */
interface TextPoint {
  node: Node;
  offset: number;
}

export class MouseSelection {
  readonly #scroller: HTMLElement;
  readonly #pages: () => readonly SelectablePage[];
  /** Where the selection started, while the button is down. */
  #start: { point: TextPoint; x: number; y: number; isMoving: boolean } | null = null;
  #mouse = { x: 0, y: 0 };

  /** @param pages Returns the pages that are shown now. */
  constructor(scroller: HTMLElement, pages: () => readonly SelectablePage[]) {
    this.#scroller = scroller;
    this.#pages = pages;
    scroller.addEventListener('mousedown', this.#onDown);
    scroller.addEventListener('scroll', this.#onScroll, { passive: true });
    window.addEventListener('mousemove', this.#onMove);
    window.addEventListener('mouseup', this.#stop);
    window.addEventListener('blur', this.#stop);
  }

  /** Stops listening. */
  destroy(): void {
    this.#stop();
    this.#scroller.removeEventListener('mousedown', this.#onDown);
    this.#scroller.removeEventListener('scroll', this.#onScroll);
    window.removeEventListener('mousemove', this.#onMove);
    window.removeEventListener('mouseup', this.#stop);
    window.removeEventListener('blur', this.#stop);
  }

  readonly #onDown = (event: MouseEvent) => {
    // The scroller itself is only hit on its scrollbar. Links handle their own clicks.
    const { target, clientX: x, clientY: y } = event;
    if (event.button !== 0 || target === this.#scroller) return;
    if (target instanceof Element && target.closest('button')) return;
    event.preventDefault();
    this.#scroller.focus({ preventScroll: true });
    const selection = window.getSelection();
    const point = this.#pointAt(x, y);
    if (!selection || !point) return;
    this.#mouse = { x, y };
    const { anchorNode, anchorOffset } = selection;
    if (event.shiftKey && anchorNode && this.#scroller.contains(anchorNode)) {
      this.#start = { point: { node: anchorNode, offset: anchorOffset }, x, y, isMoving: true };
      this.#select();
      return;
    }
    // Nothing is selected yet, but a click with Shift can continue from here.
    selection.collapse(point.node, point.offset);
    this.#start = { point, x, y, isMoving: false };
  };

  readonly #onMove = (event: MouseEvent) => {
    if (!this.#start) return;
    if ((event.buttons & 1) === 0) {
      this.#stop(); // the button was released outside the window
      return;
    }
    const { x, y, isMoving } = this.#start;
    this.#mouse = { x: event.clientX, y: event.clientY };
    if (!isMoving) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < THRESHOLD) return;
      this.#start.isMoving = true;
      requestAnimationFrame(this.#scrollAlong);
    }
    this.#select();
  };

  readonly #onScroll = () => {
    if (this.#start?.isMoving) this.#select();
  };

  readonly #stop = () => {
    this.#start = null;
  };

  /** Scrolls while the mouse is above or below the pages, faster when it is further away. */
  readonly #scrollAlong = () => {
    if (!this.#start) return;
    const { top, bottom } = this.#scroller.getBoundingClientRect();
    const { y } = this.#mouse;
    const distance = Math.min(y - top, 0) + Math.max(y - bottom, 0);
    if (distance !== 0) this.#scroller.scrollTop += Math.sign(distance) + distance / 4;
    requestAnimationFrame(this.#scrollAlong);
  };

  /** Selects from the start to the mouse. */
  #select(): void {
    const start = this.#start?.point;
    const view = this.#scroller.getBoundingClientRect();
    // Outside the view, the text at its edge is meant.
    const y = Math.min(Math.max(this.#mouse.y, view.top + 1), view.bottom - 1);
    const end = this.#pointAt(this.#mouse.x, y);
    // The start is gone when a new version of the PDF arrived in the meantime.
    if (!start?.node.isConnected || !end) return;
    window.getSelection()?.setBaseAndExtent(start.node, start.offset, end.node, end.offset);
  }

  /** Finds the letter at or nearest to a place in the window. */
  #pointAt(x: number, y: number): TextPoint | null {
    const pages = this.#pages().flatMap(({ element, layers }) =>
      layers ? [{ layers, box: element.getBoundingClientRect() }] : [],
    );
    const { layers } =
      pages[
        nearestLine(
          pages.map(({ box }) => box),
          x,
          y,
        )
      ] ?? {};
    if (!layers) return null;

    // On a page in landscape, lines go up or down on the way from the PDF to the screen.
    const turn = turned(layers.rotation);
    const [turnedX, turnedY] = turn(x, y);
    const boxOf = ({ left, top, right, bottom }: DOMRect): Box => {
      const [x1, y1] = turn(left, top);
      const [x2, y2] = turn(right, bottom);
      return {
        left: Math.min(x1, x2),
        top: Math.min(y1, y2),
        right: Math.max(x1, x2),
        bottom: Math.max(y1, y2),
      };
    };
    const lines: { box: Box; parts: { box: Box; node: Text }[] }[] = [];
    let isNew = true;
    layers.pieces.forEach(({ endsLine }, index) => {
      const span = layers.spans[index];
      const node = span?.firstChild;
      if (node instanceof Text && span?.isConnected) {
        const box = boxOf(span.getBoundingClientRect());
        const last = lines.at(-1);
        if (isNew || !last) lines.push({ box, parts: [{ box, node }] });
        else {
          last.parts.push({ box, node });
          last.box = {
            left: Math.min(last.box.left, box.left),
            top: Math.min(last.box.top, box.top),
            right: Math.max(last.box.right, box.right),
            bottom: Math.max(last.box.bottom, box.bottom),
          };
        }
        isNew = false;
      }
      if (endsLine) isNew = true;
    });
    const line =
      lines[
        nearestLine(
          lines.map(({ box }) => box),
          turnedX,
          turnedY,
        )
      ];
    const nearest = line?.parts.reduce((best, part) =>
      distanceTo(part.box, turnedX, turnedY) < distanceTo(best.box, turnedX, turnedY) ? part : best,
    );
    return nearest ? { node: nearest.node, offset: offsetIn(nearest.node, x, y) } : null;
  }
}

/** Returns a function that turns places on the screen so that the lines of the page are level. */
function turned(rotation: number): (x: number, y: number) => [number, number] {
  if (rotation === 90) return (x, y) => [y, -x];
  if (rotation === 180) return (x, y) => [-x, -y];
  if (rotation === 270) return (x, y) => [-y, x];
  return (x, y) => [x, y];
}

/** Finds the place between two letters of a piece of text that is nearest to the mouse. */
function offsetIn(node: Text, x: number, y: number): number {
  const range = document.createRange();
  const middleOf = (index: number) => {
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  };
  const first = middleOf(0);
  const last = middleOf(node.length - 1);
  // Along the line, whatever its direction is: how many letters have their middle before the
  // mouse. A single letter has no direction and is taken as level.
  const direction = node.length > 1 ? { x: last.x - first.x, y: last.y - first.y } : { x: 1, y: 0 };
  const along = (point: { x: number; y: number }) => point.x * direction.x + point.y * direction.y;
  const wanted = along({ x, y });
  let [low, high] = [0, node.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (along(middleOf(middle)) < wanted) low = middle + 1;
    else high = middle;
  }
  return low;
}
