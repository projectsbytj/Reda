/**
 * The pictures of a figure with several, beside each other as in the PDF, with the caption of
 * each part below its picture.
 *
 * CodeMirror cannot show two pieces of the document's text beside each other, so the captions of
 * the parts are drawn here, and the one that is clicked becomes an input field, as in a table.
 * The shared caption is normal text of the editor.
 */

import { Facet } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import type {
  DocumentFonts,
  FigurePart,
  FigureRow,
  FigureSize,
  Macro,
  UnitSettings,
} from '@reda/core/browser';
import { actionButton, captionButton, figureHost, showPicture } from './figureWidget.ts';
import { drawInline } from './inlineDrawing.ts';
import { createTextField, type TextField } from './textField.ts';

/** What the pictures ask the visual view to do. The element says which figure it is. */
export interface PartsHost {
  /** Writes the caption of a part. Returns false if the code would break the figure. */
  write: (view: EditorView, element: HTMLElement, part: number, code: string) => boolean;
  /** A key in the caption of a part. Returns true if it was handled. */
  key: (view: EditorView, element: HTMLElement, part: number, event: KeyboardEvent) => boolean;
}

export const partsHost = Facet.define<PartsHost, PartsHost | null>({
  combine: ([host]) => host ?? null,
});

/** How one part looks. */
export interface PartLook {
  path: string;
  size: FigureSize;
  heightLimit: number | null;
  /** Its width as a part of the text width. */
  share: number;
  position: FigurePart['position'];
  isCentered: boolean;
  /** The code of the caption; null without one. */
  caption: string | null;
  isCaptionAbove: boolean;
  /** The letter that LaTeX prints before the caption; null if there is none or if it differs. */
  letter: string | null;
}

export interface PartsLook {
  /** Which figure with parts of the document this is, for estimatedHeight. */
  index: number;
  rows: FigureRow[];
  parts: PartLook[];
  isCentered: boolean;
  hasCaption: boolean;
  /** The part whose controls are open, and whether its caption is being written. */
  picked: { part: number; isWriting: boolean } | null;
  macros: Record<string, Macro>;
  units: UnitSettings;
  fonts: DocumentFonts;
}

/** What an element shows now, to change only what is different. */
interface Shown {
  shape: string;
  captions: { element: HTMLElement; code: string | null }[];
  open: { part: number; field: TextField } | null;
  stops: (() => void)[];
}

const ALIGNMENT: Record<FigurePart['position'], string> = {
  // The first line of text is the caption, so the pictures above it end at the same height.
  t: 'baseline',
  c: 'center',
  b: 'flex-end',
};

export class PartsWidget extends WidgetType {
  readonly #look: PartsLook;
  readonly #key: string;
  static readonly #shown = new WeakMap<HTMLElement, Shown>();
  /** The elements on the page, for estimatedHeight. */
  static readonly #elements = new Map<number, HTMLElement>();

  constructor(look: PartsLook) {
    super();
    this.#look = look;
    this.#key = JSON.stringify(look);
  }

  override eq(other: PartsWidget): boolean {
    return other.#key === this.#key;
  }

  /** The height that the figure has now, so that the text does not jump; see FigureWidget. */
  override get estimatedHeight(): number {
    return (
      PartsWidget.#elements.get(this.#look.index)?.offsetHeight || this.#look.rows.length * 200
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = document.createElement('div');
    this.#show(element, view);
    return element;
  }

  /** Changes the element instead of replacing it, so the open field keeps its cursor. */
  override updateDOM(element: HTMLElement, view: EditorView): boolean {
    if (!element.classList.contains('v-parts')) return false;
    this.#show(element, view);
    view.requestMeasure();
    return true;
  }

  override destroy(element: HTMLElement): void {
    for (const stop of PartsWidget.#shown.get(element)?.stops ?? []) stop();
    for (const [index, shown] of PartsWidget.#elements) {
      if (shown === element) PartsWidget.#elements.delete(index);
    }
  }

  /** The editor handles clicks. The field of a caption works by itself. */
  override ignoreEvent(event: Event): boolean {
    return event.target instanceof HTMLTextAreaElement && !/^drag|^drop/.test(event.type);
  }

  #show(element: HTMLElement, view: EditorView): void {
    const { index, parts, picked, rows, isCentered, hasCaption, macros, units } = this.#look;
    PartsWidget.#elements.set(index, element);
    const shape = JSON.stringify([
      rows,
      isCentered,
      hasCaption,
      macros,
      units,
      parts.map((part) => ({ ...part, caption: part.caption !== null })),
    ]);
    let shown = PartsWidget.#shown.get(element);
    if (shown?.shape !== shape) {
      for (const stop of shown?.stops ?? []) stop();
      shown = { shape, open: null, ...this.#build(element, view) };
      PartsWidget.#shown.set(element, shown);
    }
    const { captions } = shown;
    element.querySelectorAll('.v-part').forEach((part) => {
      part.classList.toggle(
        'v-picked',
        Number((part as HTMLElement).dataset['part']) === picked?.part,
      );
    });

    const writing = picked?.isWriting ? picked.part : null;
    if (shown.open && shown.open.part !== writing) {
      captions[shown.open.part]!.code = null;
      shown.open = null;
    }
    parts.forEach(({ caption }, part) => {
      const place = captions[part]!;
      if (caption === null) return;
      if (part === writing) this.#showField(element, shown, view, part, caption);
      else if (place.code !== caption) {
        place.element.replaceChildren(drawInline(caption, macros, units));
        if (caption === '') {
          const placeholder = document.createElement('span');
          placeholder.className = 'v-placeholder';
          placeholder.textContent = 'Write a caption';
          place.element.append(placeholder);
        }
      }
      place.code = caption;
    });
  }

  /** Creates the rows with their pictures, and empty places for the captions. */
  #build(element: HTMLElement, view: EditorView): Pick<Shown, 'captions' | 'stops'> {
    const { rows, parts, isCentered, hasCaption } = this.#look;
    element.className = 'v-figure v-parts';
    element.classList.toggle('v-center', isCentered);
    const captions: Shown['captions'] = [];
    const stops: Shown['stops'] = [];
    const lines = rows.map((row) => {
      const line = document.createElement('div');
      line.className = 'v-row';
      line.classList.toggle('v-space-above', row.hasSpaceAbove);
      row.parts.forEach((index, place) => {
        const { element: part, caption, stop } = this.#buildPart(view, index);
        captions[index] = { element: caption, code: null };
        if (stop) stops.push(stop);
        line.append(part);
        const gap = row.gaps[place];
        if (!gap) return;
        const space = document.createElement('div');
        space.style.flex = gap.isSpread ? '1 1 0' : `0 1 ${gap.width * 100}%`;
        line.append(space);
      });
      return line;
    });
    element.replaceChildren(...lines, ...(hasCaption ? [] : [captionButton()]));
    element.setAttribute('aria-label', `Figure with ${parts.length} images`);
    return { captions, stops };
  }

  #buildPart(view: EditorView, index: number) {
    const look = this.#look.parts[index]!;
    const element = document.createElement('div');
    element.className = 'v-part';
    element.dataset['part'] = String(index);
    element.style.flex = `0 0 ${look.share * 100}%`;
    element.style.alignSelf = ALIGNMENT[look.position];

    const picture = document.createElement('div');
    picture.className = 'v-picture';
    picture.style.margin = look.isCentered ? '0 auto' : '0';

    const line = document.createElement('div');
    const caption = document.createElement('span');
    caption.className = 'v-part-text';
    if (look.caption === null) {
      line.className = 'v-add-caption';
      line.append(actionButton('Add caption', 'add-part-caption'));
    } else {
      line.className = 'v-part-caption';
      line.title = 'Click to change the caption';
      if (look.letter !== null) {
        const letter = document.createElement('span');
        letter.className = 'v-number';
        letter.textContent = `(${look.letter})`;
        line.append(letter);
      }
      line.append(caption);
    }
    element.append(...(look.isCaptionAbove ? [line, picture] : [picture, line]));

    const pictures = view.state.facet(figureHost)?.pictures;
    const show = () => {
      if (pictures) showPicture(picture, pictures.get(look.path), look, look.share);
    };
    // Listening comes first, because it also starts the loading.
    const stop = pictures?.watch(look.path, () => {
      show();
      view.requestMeasure();
    });
    show();
    return { element, caption, stop };
  }

  /** Shows the field in a caption. What the user is typing stays as it is. */
  #showField(element: HTMLElement, shown: Shown, view: EditorView, part: number, code: string) {
    if (shown.open) {
      shown.open.field.show(code);
      return;
    }
    const host = () => view.state.facet(partsHost);
    const input = document.createElement('textarea');
    input.rows = 1;
    input.placeholder = 'Write a caption';
    const { letter } = this.#look.parts[part]!;
    const field = createTextField(input, code, {
      label: letter === null ? `Caption of image ${part + 1}` : `Caption of (${letter})`,
      fonts: this.#look.fonts,
      onWrite: (written) => host()?.write(view, element, part, written) ?? false,
      onKey: (event) => host()?.key(view, element, part, event) ?? false,
    });
    const state = { part, field };
    shown.open = state;
    shown.captions[part]!.element.replaceChildren(input);
    field.focus(() => shown.open === state);
  }
}
