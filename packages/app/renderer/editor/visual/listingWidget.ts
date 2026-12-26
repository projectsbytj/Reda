/**
 * The card of a file with program code in the visual view: its name and its first lines. The
 * caption is not part of it: that stays normal text of the editor.
 */

import { Facet } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import type { LineRange } from '@reda/core/browser';
import type { CodeStore, ShownCode } from './codeStore.ts';
import { describeLines } from './listingLines.ts';

/** What listings need from the rest of the app. */
export interface ListingHost {
  files: CodeStore;
  /** Adds a file to the project and shows it in the listing at a position. */
  replaceFile: (listing: number, file: File) => void;
  /** Shows the file in the file manager. */
  showInFolder: (path: string) => void;
}

/** Gives the visual view its ListingHost. */
export const listingHost = Facet.define<ListingHost, ListingHost | null>({
  combine: ([host]) => host ?? null,
});

/** Everything that decides how the card looks. */
export interface ListingLook {
  /** Counts the listings of the document, so that two with the same file are different. */
  index: number;
  /** The path of the file in the document. */
  path: string;
  /** The lines that the PDF shows; null for all of them. */
  lines: LineRange | null;
  /** The number beside the first line, or null if the PDF has no numbers. */
  firstNumber: number | null;
  /** True while the controls of the card are open. */
  isPicked: boolean;
  hasCaption: boolean;
}

const MESSAGES = {
  missing: 'was not found.',
  outside: 'is outside the project folder, so Reda does not show it.',
  unsupported: 'cannot be shown. It is no text, or it is larger than 5 MB.',
};

/** Creates a button; listingEditing.ts handles clicks on elements with this attribute. */
function actionButton(label: string, action: 'find' | 'add-caption'): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'v-button';
  button.textContent = label;
  button.dataset['listingAction'] = action;
  return button;
}

/** Creates an element with a class and a text. */
function part(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** Fills the card with the lines, or with the reason why there are none. */
function showCode(card: HTMLElement, code: ShownCode, look: ListingLook): void {
  const { path, lines, firstNumber } = look;
  const isMessage = code.status !== 'found' && code.status !== 'loading';
  card.classList.toggle('v-listing-message', isMessage);
  card.title = isMessage ? '' : 'Click to change the program code';
  if (isMessage) {
    const buttons = code.status === 'missing' ? [actionButton('Find file', 'find')] : [];
    card.replaceChildren(part('span', '', `${path} ${MESSAGES[code.status]}`), ...buttons);
    return;
  }
  const head = part('div', 'v-listing-head');
  head.append(part('span', 'v-listing-name', path));
  if (code.status === 'loading') {
    // Another range of the same file: the old lines stay until the new ones are here.
    if (!card.querySelector('.v-listing-lines')) card.replaceChildren(head);
    return;
  }
  head.append(part('span', 'v-listing-info', describeLines(lines, code.lineCount)));
  const list = part('div', 'v-listing-lines');
  const last = (firstNumber ?? 1) + code.lines.length - 1;
  list.style.setProperty('--number-width', `${String(last).length}ch`);
  for (const [index, line] of code.lines.entries()) {
    const row = part('div', 'v-listing-line');
    if (firstNumber !== null) {
      row.append(part('span', 'v-listing-number', String(firstNumber + index)));
    }
    row.append(part('span', 'v-listing-code', line || ' '));
    list.append(row);
  }
  const first = lines?.first ?? 1;
  const shown = Math.min(lines?.last ?? code.lineCount, code.lineCount) - first + 1;
  const rest = shown - code.lines.length;
  const more =
    rest > 0
      ? [part('div', 'v-listing-more', `${rest} more ${rest === 1 ? 'line' : 'lines'} in the PDF`)]
      : [];
  card.replaceChildren(head, list, ...more);
}

export class ListingWidget extends WidgetType {
  readonly #look: ListingLook;
  readonly #key: string;
  /** Stops listening for news about the file, for every element that shows one. */
  static readonly #stops = new WeakMap<HTMLElement, () => void>();
  /** The elements on the page by the index of their listing; see estimatedHeight. */
  static readonly #elements = new Map<number, HTMLElement>();

  constructor(look: ListingLook) {
    super();
    this.#look = look;
    this.#key = JSON.stringify(look);
  }

  override eq(other: ListingWidget): boolean {
    return other.#key === this.#key;
  }

  /** The height that the card has now; see FigureWidget for why it matters. */
  override get estimatedHeight(): number {
    return ListingWidget.#elements.get(this.#look.index)?.offsetHeight || -1;
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = document.createElement('div');
    element.append(part('div', 'v-listing-card'));
    this.#connect(element, view);
    return element;
  }

  /** Changes the element instead of replacing it, so that nothing flashes. */
  override updateDOM(element: HTMLElement, view: EditorView): boolean {
    if (!element.classList.contains('v-listing')) return false;
    ListingWidget.#stops.get(element)?.();
    this.#connect(element, view);
    return true;
  }

  override destroy(element: HTMLElement): void {
    ListingWidget.#stops.get(element)?.();
    ListingWidget.#stops.delete(element);
    for (const [index, shown] of ListingWidget.#elements) {
      if (shown === element) ListingWidget.#elements.delete(index);
    }
  }

  /** Lets the editor handle clicks. */
  override ignoreEvent(): boolean {
    return false;
  }

  /** Shows the lines now, and again whenever there is news about the file. */
  #connect(element: HTMLElement, view: EditorView): void {
    const { index, path, lines, isPicked, hasCaption } = this.#look;
    ListingWidget.#elements.set(index, element);
    element.className = 'v-listing';
    element.classList.toggle('v-picked', isPicked);
    element.querySelector('.v-add-caption')?.remove();
    if (!hasCaption) {
      const line = part('div', 'v-add-caption');
      line.append(actionButton('Add caption', 'add-caption'));
      element.append(line);
    }
    const files = view.state.facet(listingHost)?.files;
    if (!files) return;
    const card = element.querySelector<HTMLElement>('.v-listing-card')!;
    const show = () => {
      showCode(card, files.get(path, lines), this.#look);
      view.requestMeasure();
    };
    // Listening comes first, because it also starts the reading.
    ListingWidget.#stops.set(element, files.watch(path, lines, show));
    showCode(card, files.get(path, lines), this.#look);
  }
}
