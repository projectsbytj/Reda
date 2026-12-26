/**
 * The bar above a selected picture: width, placement, another image, and the code. If the
 * picture is a part of a figure, it also moves and removes that part.
 */

import { redo, undo } from '@codemirror/commands';
import type { EditorView, TooltipView } from '@codemirror/view';
import {
  figureHeightLimit,
  figureImage,
  figurePlacement,
  figureSize,
  PART_PERCENT,
  type FigureNode,
  type FigureSize,
  type PlacementChoice,
} from '@reda/core/browser';

import { barButton, controlBar } from './controlBar.ts';
import { figureHost, pictureWidth } from './figureWidget.ts';

const WIDTHS = [
  ['Small', 40],
  ['Medium', 60],
  ['Large', 80],
  ['Full', 100],
] as const;
/** Widths of a part of a figure, which leave some space between the pictures. */
const PART_WIDTHS = [
  ['Third', 31],
  ['Half', 48],
  ['Two thirds', 64],
] as const;

const PLACEMENTS: readonly [PlacementChoice, string][] = [
  ['near', 'Near this text'],
  ['top', 'Top of a page'],
  ['here', 'Exactly here'],
];

export interface FigureControlsOptions {
  /** Returns the selected figure as it is now, or null if it is gone. */
  figure: () => FigureNode | null;
  /** Returns which part of the figure is selected; null if it has only one image. */
  part: () => number | null;
  onWidth: (percent: number) => void;
  onPartWidth: (percent: number) => void;
  onMove: (direction: 'left' | 'right') => void;
  onRemovePart: () => void;
  onAddBeside: () => void;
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
  const { figure, part, onWidth, onPartWidth, onPlacement, onReplace, onEditCode, onClose } =
    options;
  const dom = document.createElement('div');
  dom.className = 'figure-controls';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Figure');

  /** The selected part of the figure as it is now, or null. */
  const partNode = () => figure()?.parts[part() ?? -1] ?? null;
  const name = document.createElement('span');
  name.className = 'figure-part-name';

  const setWidth = (percent: number) => (partNode() ? onPartWidth : onWidth)(percent);
  const widths = [...WIDTHS, ...PART_WIDTHS].map(([label, percent], index) => ({
    percent,
    isForPart: index >= WIDTHS.length,
    element: barButton(label, `${percent} % of the text width`, () => setWidth(percent)),
  }));
  const moveLeft = barButton('←', 'Change places with the image before it', () =>
    options.onMove('left'),
  );
  const moveRight = barButton('→', 'Change places with the image after it', () =>
    options.onMove('right'),
  );
  moveLeft.setAttribute('aria-label', 'Move left');
  moveRight.setAttribute('aria-label', 'Move right');
  const remove = barButton('Remove image', 'The file stays in the project', options.onRemovePart);

  const field = document.createElement('input');
  field.type = 'text';
  field.setAttribute('aria-label', 'Width');
  field.title = `Width in percent of the text width, from ${PART_PERCENT.min} to ${PART_PERCENT.max}`;
  field.addEventListener('focus', () => field.select());
  /** The width of the selected part, or of the image. */
  const sizeNow = (): FigureSize | null => {
    const node = figure();
    const now = partNode();
    return now ? { kind: 'share', share: now.share } : node && figureSize(node);
  };
  /** Uses the typed width. Anything that is not a number is taken back. */
  const useField = () => {
    const typed = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(field.value)?.[1]?.replace(',', '.');
    const size = sizeNow();
    if (typed && size && field.value !== describeSize(size)) {
      const { min, max } = PART_PERCENT;
      setWidth(Math.min(Math.max(Math.round(Number(typed)), min), max));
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
    const shown = partNode();
    const node = shown ?? figure();
    if (!node || !pictures) return;
    const path = figureImage(view.state.doc.toString(), node);
    if (watched?.path !== path) {
      watched?.stop();
      watched = { path, stop: pictures.watch(path, showNote) };
    }
    const { size } = pictures.get(path);
    const limit = figureHeightLimit(node);
    const width = size && pictureWidth(figureSize(node), limit, size, shown?.share);
    note.hidden = !width?.isLimited;
  };

  dom.append(
    name,
    ...widths.map(({ element }) => element),
    field,
    moveLeft,
    moveRight,
    placement,
    barButton('Replace image', 'Choose another image; the caption stays', onReplace),
    barButton(
      'Add image beside it',
      'Choose an image. You can also drop one on the edge of the picture',
      options.onAddBeside,
    ),
    remove,
    barButton('Edit code', 'Show the LaTeX code of the figure', onEditCode),
    note,
  );

  /** Shows the values of the figure. */
  const show = () => {
    const node = figure();
    if (!node) return;
    const size = sizeNow()!;
    const index = part();
    const isPart = index !== null;
    const { letter } = partNode() ?? {};
    name.hidden = !isPart;
    name.textContent = letter ? `Image (${letter})` : `Image ${(index ?? 0) + 1}`;
    for (const button of [moveLeft, moveRight, remove]) button.hidden = !isPart;
    moveLeft.disabled = index === 0;
    moveRight.disabled = index === node.parts.length - 1;
    remove.disabled = node.parts.length < 2;
    for (const { percent, element, isForPart } of widths) {
      element.hidden = isForPart !== isPart;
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

  const bar = controlBar(view, dom, {
    target: '.v-picked .v-picture',
    onClose,
    onDocumentChange: show,
    onDestroy: () => watched?.stop(),
  });
  let shownPart = part();
  return {
    ...bar,
    update(update) {
      bar.update?.(update);
      // The bar stays when another part of the same figure is selected.
      if (part() !== shownPart) show();
      shownPart = part();
    },
  };
}

/**
 * Lets the user choose image files.
 *
 * @param isMultiple Whether more than one can be chosen.
 */
export function chooseImage(
  onChoice: (images: File[]) => void,
  endings = '.png,.jpg,.jpeg,.pdf',
  isMultiple = false,
): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = endings;
  input.multiple = isMultiple;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0) onChoice(files);
  });
  input.click();
}
