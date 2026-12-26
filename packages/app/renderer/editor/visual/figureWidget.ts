/**
 * The picture of a figure in the visual view. Its caption is not part of it: that stays
 * normal text of the editor.
 */

import { Facet } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import type { FigureSize } from '@reda/core/browser';
import type { Picture, PictureStore } from './pictures.ts';

/** What figures need from the rest of the app. */
export interface FigureHost {
  pictures: PictureStore;
  /**
   * Saves an image in the project and shows it in a figure.
   *
   * @param figure Where the figure starts.
   * @param part Which of its parts; 0 for a figure with one image.
   */
  replaceImage: (figure: number, part: number, image: File) => void;
  /** Lets the user choose images, and puts them beside another one of a figure. */
  addImage: (figure: number, part: number) => void;
}

/** Gives the visual view its FigureHost. */
export const figureHost = Facet.define<FigureHost, FigureHost | null>({
  combine: ([host]) => host ?? null,
});

/** Everything that decides how the picture looks. */
export interface FigureLook {
  /** The path of the image in the document. */
  path: string;
  size: FigureSize;
  /** The largest height in points, or null. */
  heightLimit: number | null;
  isCentered: boolean;
  /** True while the controls of the figure are open. */
  isPicked: boolean;
  hasCaption: boolean;
}

/** The text width of a normal article in points of 1/72.27 inch. */
const TEXT_WIDTH = 345;
/** Taller pictures are shown smaller, so that they fit on the screen with their caption. */
const MAX_HEIGHT_REM = 28;

const MESSAGES = {
  missing: 'was not found',
  outside: 'is outside the project folder, so Reda does not show it',
  unsupported: 'cannot be shown. LaTeX needs a PNG, JPG or PDF file',
};

/**
 * Calculates how large a picture is in the PDF.
 *
 * A length such as 8 cm is compared with the text width of a normal article, because only
 * LaTeX knows the real one.
 *
 * @param limit The largest height in points, or null.
 * @param share The part of the text width that is there for the picture.
 * @returns The part of that width in percent, and whether the limit made it smaller.
 */
export function pictureWidth(
  size: FigureSize,
  limit: number | null,
  natural: { width: number; height: number },
  share = 1,
): { percent: number; isLimited: boolean } {
  const ratio = natural.width / natural.height;
  const available = share * TEXT_WIDTH;
  const points =
    size.kind === 'share'
      ? size.share * available
      : size.kind === 'width'
        ? size.points
        : size.kind === 'height'
          ? size.points * ratio
          : natural.width * (size.kind === 'original' ? size.scale : 1);
  const isLimited = limit !== null && limit * ratio < points;
  const width = isLimited ? limit * ratio : points;
  return { percent: Math.min((width / available) * 100, 100), isLimited };
}

/**
 * Shows a picture as it is known now, or says why there is none.
 *
 * @param picture The element with the class v-picture.
 * @param share See pictureWidth.
 */
export function showPicture(
  picture: HTMLElement,
  { status, image, size: natural }: Picture,
  { path, size, heightLimit }: Pick<FigureLook, 'path' | 'size' | 'heightLimit'>,
  share = 1,
): void {
  const isMessage = status !== 'ready' && status !== 'loading';
  picture.classList.toggle('v-picture-message', isMessage);
  // Until the size is known, a usual shape keeps the place free.
  const { width, height } = natural ?? { width: 300, height: 200 };
  const { percent } = pictureWidth(size, heightLimit, { width, height }, share);
  picture.style.width = isMessage
    ? ''
    : `min(${percent}%, ${(MAX_HEIGHT_REM * width) / height}rem)`;
  picture.style.aspectRatio = isMessage ? '' : `${width} / ${height}`;
  picture.title = isMessage ? '' : 'Click to change the picture';

  if (status === 'ready' && image) {
    // An element can only be in one place, but two figures can show the same image.
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Image ${path}`);
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    picture.replaceChildren(canvas);
  } else if (isMessage) {
    const message = document.createElement('span');
    message.textContent = `${path} ${MESSAGES[status]}.`;
    picture.replaceChildren(message, actionButton('Find image', 'find'));
  }
  // While an image is read again, the old picture stays.
}

/** The line with the button for a caption of the whole figure. */
export function captionButton(): HTMLElement {
  const line = document.createElement('div');
  line.className = 'v-add-caption';
  line.append(actionButton('Add caption', 'add-caption'));
  return line;
}

export class FigureWidget extends WidgetType {
  readonly #look: FigureLook;
  readonly #key: string;
  /** Stops listening for news about the image, for every element that shows one. */
  static readonly #stops = new WeakMap<HTMLElement, () => void>();
  /** The elements on the page by the path of their image; see estimatedHeight. */
  static readonly #elements = new Map<string, HTMLElement>();

  constructor(look: FigureLook) {
    super();
    this.#look = look;
    this.#key = JSON.stringify(look);
  }

  override eq(other: FigureWidget): boolean {
    return other.#key === this.#key;
  }

  /**
   * The height that the figure has now.
   *
   * CodeMirror asks for it when the figure changes, for example because it was selected.
   * Otherwise it assumes one line of text until it has measured again. If the text scrolled in
   * the same moment, it then also scrolls to make up for the difference, and the picture jumps
   * away under the mouse.
   */
  override get estimatedHeight(): number {
    return FigureWidget.#elements.get(this.#look.path)?.offsetHeight || -1;
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = document.createElement('div');
    const picture = document.createElement('div');
    picture.className = 'v-picture';
    element.append(picture);
    this.#connect(element, view);
    return element;
  }

  /** Changes the element instead of replacing it, so the picture never flashes. */
  override updateDOM(element: HTMLElement, view: EditorView): boolean {
    if (!element.classList.contains('v-figure')) return false;
    FigureWidget.#stops.get(element)?.();
    this.#connect(element, view);
    return true;
  }

  override destroy(element: HTMLElement): void {
    FigureWidget.#stops.get(element)?.();
    FigureWidget.#stops.delete(element);
    for (const [path, shown] of FigureWidget.#elements) {
      if (shown === element) FigureWidget.#elements.delete(path);
    }
  }

  /** Lets the editor handle clicks. */
  override ignoreEvent(): boolean {
    return false;
  }

  /** Shows the picture now, and again whenever there is news about it. */
  #connect(element: HTMLElement, view: EditorView): void {
    FigureWidget.#elements.set(this.#look.path, element);
    const pictures = view.state.facet(figureHost)?.pictures;
    if (!pictures) return;
    const show = () => {
      this.#show(element, pictures);
      view.requestMeasure();
    };
    // Listening comes first, because it also starts the loading.
    FigureWidget.#stops.set(element, pictures.watch(this.#look.path, show));
    this.#show(element, pictures);
  }

  #show(element: HTMLElement, pictures: PictureStore): void {
    const { path, isCentered, isPicked, hasCaption } = this.#look;
    element.className = 'v-figure';
    element.classList.toggle('v-center', isCentered);
    element.classList.toggle('v-picked', isPicked);

    showPicture(element.querySelector<HTMLElement>('.v-picture')!, pictures.get(path), this.#look);
    element.querySelector('.v-add-caption')?.remove();
    if (!hasCaption) element.append(captionButton());
  }
}

/** Creates a button; visualView.ts handles clicks on elements with this attribute. */
export function actionButton(
  label: string,
  action: 'find' | 'add-caption' | 'add-part-caption',
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'v-button';
  button.textContent = label;
  button.dataset['figureAction'] = action;
  return button;
}
