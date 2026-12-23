/**
 * The bar above a selected picture: width, placement, another image, and the code.
 */

import { redo, undo } from '@codemirror/commands';
import type { EditorView, TooltipView } from '@codemirror/view';
import {
  figureHeightLimit,
  figureImage,
  figurePlacement,
  figureSize,
  type FigureNode,
  type FigureSize,
  type PlacementChoice,
} from '@reda/core/browser';

import { figureHost, pictureWidth } from './figureWidget.ts';

const WIDTHS = [
  ['Small', 40],
  ['Medium', 60],
  ['Large', 80],
  ['Full', 100],
] as const;
/** The limits for a typed width, in percent of the text width. */
const MIN_PERCENT = 5;
const MAX_PERCENT = 100;

const PLACEMENTS: readonly [PlacementChoice, string][] = [
  ['near', 'Near this text'],
  ['top', 'Top of a page'],
  ['here', 'Exactly here'],
];

/** Space between the bar and the picture, in CSS pixels. */
const GAP = 6;

export interface FigureControlsOptions {
  /** Returns the selected figure as it is now, or null if it is gone. */
  figure: () => FigureNode | null;
  onWidth: (percent: number) => void;
  onPlacement: (choice: PlacementChoice) => void;
  onReplace: () => void;
  onEditCode: () => void;
  onClose: () => void;
}

/** The size as text, such as "80 %" or "8 cm". */
function describeSize(size: FigureSize): string {
  if (size.kind === 'share') return `${Math.round(size.share * 1000) / 10} %`;
  if (size.kind !== 'original') return size.label;
  return size.scale === 1 ? 'Original size' : `${Math.round(size.scale * 100)} % of original`;
}

/** Creates the bar. CodeMirror calls this when it shows it. */
export function createFigureControls(
  view: EditorView,
  options: FigureControlsOptions,
): TooltipView {
  const { figure, onWidth, onPlacement, onReplace, onEditCode, onClose } = options;
  const dom = document.createElement('div');
  dom.className = 'figure-controls';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Figure');

  const button = (label: string, title: string, onClick: () => void) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.title = title;
    element.addEventListener('click', onClick);
    return element;
  };

  const widths = WIDTHS.map(([label, percent]) => ({
    percent,
    element: button(label, `${percent} % of the text width`, () => onWidth(percent)),
  }));

  const field = document.createElement('input');
  field.type = 'text';
  field.setAttribute('aria-label', 'Width');
  field.title = `Width in percent of the text width, from ${MIN_PERCENT} to ${MAX_PERCENT}`;
  field.addEventListener('focus', () => field.select());
  /** Uses the typed width. Anything that is not a number is taken back. */
  const useField = () => {
    const typed = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(field.value)?.[1]?.replace(',', '.');
    const node = figure();
    if (typed && node && field.value !== describeSize(figureSize(node))) {
      onWidth(Math.min(Math.max(Math.round(Number(typed)), MIN_PERCENT), MAX_PERCENT));
    }
    show();
  };
  field.addEventListener('change', useField);

  const placement = document.createElement('select');
  placement.setAttribute('aria-label', 'Placement');
  placement.title = 'Where LaTeX may put the figure';
  placement.addEventListener('change', () => onPlacement(placement.value as PlacementChoice));

  // Without this, choosing a larger width would seem to do nothing.
  const note = document.createElement('span');
  note.className = 'figure-note';
  note.textContent = 'As large as the page allows';
  note.title = 'A larger width would make the figure taller than the page.';

  const pictures = view.state.facet(figureHost)?.pictures;
  /** The image whose size decides about the note. It can change while the bar is open. */
  let watched: { path: string; stop: () => void } | null = null;
  const showNote = () => {
    const node = figure();
    if (!node || !pictures) return;
    const path = figureImage(view.state.doc.toString(), node);
    if (watched?.path !== path) {
      watched?.stop();
      watched = { path, stop: pictures.watch(path, showNote) };
    }
    const { size } = pictures.get(path);
    const limit = figureHeightLimit(node);
    note.hidden = !size || !pictureWidth(figureSize(node), limit, size).isLimited;
  };

  dom.append(
    ...widths.map(({ element }) => element),
    field,
    placement,
    button('Replace image', 'Choose another image; the caption stays', onReplace),
    button('Edit code', 'Show the LaTeX code of the figure', onEditCode),
    note,
  );

  /** Shows the values of the figure. */
  const show = () => {
    const node = figure();
    if (!node) return;
    const size = figureSize(node);
    for (const { percent, element } of widths) {
      const isActive = size.kind === 'share' && size.share === percent / 100;
      element.setAttribute('aria-pressed', String(isActive));
    }
    field.value = describeSize(size);
    showNote();

    const choice = figurePlacement(view.state.doc.toString(), node);
    placement.replaceChildren(
      // LaTeX does not support [H] for a figure over two columns.
      ...PLACEMENTS.filter(([name]) => name !== 'here' || !node.isWide || choice === 'here').map(
        ([name, label]) => new Option(label, name),
      ),
    );
    if (choice === null) {
      const custom = new Option('Custom', '');
      custom.disabled = true;
      placement.prepend(custom);
    }
    placement.value = choice ?? '';
  };
  show();

  // Clicking a button must not take the focus, so that keys still go to the picture.
  dom.addEventListener('mousedown', (event) => {
    if (event.target instanceof HTMLButtonElement) event.preventDefault();
  });
  dom.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const isShortcut = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (key === 'escape') {
      show(); // also takes back a width that was only half typed
      onClose();
    } else if (key === 'enter' && event.target === field) useField();
    else if (isShortcut && (key === 'z' || key === 'y') && event.target !== field) {
      (key === 'y' || event.shiftKey ? redo : undo)(view);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });

  /** A click anywhere outside the editor closes the bar too. */
  const onOutside = (event: PointerEvent) => {
    if (!view.dom.contains(event.target as Node)) onClose();
  };
  document.addEventListener('pointerdown', onOutside);

  return {
    dom,
    resize: false,
    update: ({ docChanged }) => {
      if (docChanged) show();
    },
    destroy: () => {
      watched?.stop();
      document.removeEventListener('pointerdown', onOutside);
    },
    // CodeMirror would put it beside the text; it belongs above the middle of the picture.
    getCoords: () => {
      const area = view.scrollDOM.getBoundingClientRect();
      dom.style.maxWidth = `${area.width - 2 * GAP}px`;
      const picture = view.contentDOM.querySelector('.v-picked .v-picture');
      const box = (picture ?? view.contentDOM).getBoundingClientRect();
      const { width, height } = dom.getBoundingClientRect();
      const left = (box.left + box.right - width) / 2;
      // When the top of the picture is not visible, the bar covers its visible part.
      const top = Math.max(box.top - GAP, area.top + height + GAP);
      return {
        left: Math.max(area.left + GAP, Math.min(left, area.right - width - GAP)),
        right: box.right,
        top,
        bottom: Math.max(box.bottom, box.top),
      };
    },
  };
}

/** Lets the user choose an image file. */
export function chooseImage(onChoice: (image: File) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.png,.jpg,.jpeg,.pdf';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) onChoice(file);
  });
  input.click();
}
