/**
 * The small elements that the visual view draws in place of code.
 *
 * Text from the document is only ever added as text, never as HTML. The one exception is
 * the output of MathLive, which mathRendering.ts checks first.
 */

import { WidgetType } from '@codemirror/view';

/** A piece of text with a style: bullets, special characters and chips. */
export class TextWidget extends WidgetType {
  readonly #text: string;
  readonly #className: string;
  readonly #block: boolean;
  readonly #title: string;

  /**
   * @param className Style from styles.css. Elements with the class "v-open" can be
   *   clicked; visualView.ts handles that.
   * @param title What a click does, for elements with "v-open".
   */
  constructor(
    text: string,
    className: string,
    block = false,
    title = 'Click to see the LaTeX code',
  ) {
    super();
    this.#text = text;
    this.#className = className;
    this.#block = block;
    this.#title = title;
  }

  override eq(other: TextWidget): boolean {
    return (
      other.#text === this.#text &&
      other.#className === this.#className &&
      other.#block === this.#block
    );
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('span');
    element.className = this.#className;
    element.textContent = this.#text;
    // References have a box of their own when the mouse is on them.
    const hasTitle =
      element.classList.contains('v-open') && !element.classList.contains('v-reference');
    if (hasTitle) element.title = this.#title;
    if (!this.#block) return element;
    const frame = document.createElement('div');
    frame.className = 'v-block';
    frame.append(element);
    return frame;
  }

  /** Lets the editor handle clicks. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** A drawn equation. */
export class FormulaWidget extends WidgetType {
  readonly #html: string;
  readonly #display: boolean;
  readonly #number: string;
  readonly #block: boolean;

  /**
   * @param display True for an equation that the PDF shows centered on its own line.
   * @param block True when it also has its own line in the source.
   * @param number Shown at the right side; empty for none.
   */
  constructor(html: string, display: boolean, block: boolean, number = '') {
    super();
    this.#html = html;
    this.#number = number;
    this.#display = display;
    this.#block = block;
  }

  override eq(other: FormulaWidget): boolean {
    return (
      other.#html === this.#html &&
      other.#number === this.#number &&
      other.#display === this.#display &&
      other.#block === this.#block
    );
  }

  override toDOM(): HTMLElement {
    const element = document.createElement(this.#block ? 'div' : 'span');
    element.className = this.#display ? 'v-open v-formula v-formula-block' : 'v-open v-formula';
    element.title = 'Click to edit the equation';
    element.innerHTML = this.#html;
    if (this.#number) {
      const number = document.createElement('span');
      number.className = 'v-equation-number';
      number.textContent = this.#number;
      element.append(number);
    }
    return element;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}
