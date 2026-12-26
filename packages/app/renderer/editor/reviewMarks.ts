/**
 * Shows the changes by an AI assistant in the text: new text in green, removed text in red
 * and crossed out, and two buttons at the change that the user looks at.
 *
 * The changes move along with the text. Typing inside one counts as keeping it.
 */

import { invertedEffects } from '@codemirror/commands';
import {
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range as DecorationRange,
  type Transaction,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  showTooltip,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import { compareWords, endOf, type AiChange } from '@reda/core/browser';
import { factsOf } from './documentFacts.ts';
import { drawInline } from './visual/inlineDrawing.ts';
import { drawnMacros, hiddenRanges } from './visual/visualView.ts';

export interface Review {
  changes: readonly AiChange[];
  /** Whether the marks are visible. */
  isShown: boolean;
  /** Id of the change with the buttons. */
  current: string | null;
}

const NO_REVIEW: Review = { changes: [], isShown: false, current: null };

/** Replaces the changes. Their places are those in the text after the transaction. */
export const setReview = StateEffect.define<Review>();

/** Moves the changes along with an edit, and drops those that the user has typed in. */
function moveChanges(changes: readonly AiChange[], transaction: Transaction): AiChange[] {
  return changes.flatMap((change) => {
    const { from } = change;
    const end = endOf(change);
    let isTouched = false;
    transaction.changes.iterChangedRanges((start, stop) => {
      // Text directly before or after a change does not belong to it.
      const isInside = start === stop ? from < start && start < end : start < end && stop > from;
      if (isInside || (from === end && start < from && from < stop)) isTouched = true;
    });
    return isTouched ? [] : [{ ...change, from: transaction.changes.mapPos(from, 1) }];
  });
}

/** Holds the changes of the open file. */
export const reviewField = StateField.define<Review>({
  create: () => NO_REVIEW,
  update(value, transaction) {
    const next = transaction.effects.find((effect) => effect.is(setReview))?.value;
    if (next) return next;
    if (!transaction.docChanged || value.changes.length === 0) return value;
    return { ...value, changes: moveChanges(value.changes, transaction) };
  },
});

/** Removed text, or a note next to something that is drawn as a whole. */
class ReviewWidget extends WidgetType {
  readonly #text: string;
  readonly #state: EditorState | null;
  readonly #kind: 'removed' | 'note';
  readonly #block: boolean;

  /** @param state Given in the visual view, which draws the removed text like the rest. */
  constructor(text: string, kind: 'removed' | 'note', block: boolean, state: EditorState | null) {
    super();
    this.#text = text;
    this.#kind = kind;
    this.#block = block;
    this.#state = state;
  }

  override eq(other: ReviewWidget): boolean {
    return (
      other.#text === this.#text &&
      other.#kind === this.#kind &&
      other.#block === this.#block &&
      (other.#state === null) === (this.#state === null)
    );
  }

  override toDOM(): HTMLElement {
    const element = document.createElement(this.#kind === 'removed' ? 'del' : 'span');
    element.className = this.#kind === 'removed' ? 'review-removed' : 'review-note';
    if (this.#kind === 'removed' && this.#state) {
      element.append(drawInline(this.#text, drawnMacros(this.#state), factsOf(this.#state).units));
    } else element.textContent = this.#text;
    if (!this.#block) return element;
    const frame = document.createElement('div');
    frame.append(element);
    return frame;
  }
}

function drawReview(state: EditorState): DecorationSet {
  const { changes, isShown, current } = state.field(reviewField);
  if (!isShown) return Decoration.none;
  // Null in the code view, where nothing is hidden.
  const hidden = hiddenRanges(state);
  const { doc } = state;

  /** The hidden code around a place, and whether it takes complete lines. */
  const coverOf = (from: number, to: number) => {
    let cover: { from: number; isBlock: boolean } | null = null;
    hidden?.between(from, to, (start, end) => {
      const isBlock = doc.lineAt(start).from === start && doc.lineAt(end).to === end;
      const isOver = isBlock ? start <= from && from <= end : start < from && from < end;
      if (!isOver || start === end) return undefined;
      cover = { from: start, isBlock };
      return false;
    });
    return cover as { from: number; isBlock: boolean } | null;
  };

  const drawn: DecorationRange<Decoration>[] = [];
  const add = (at: number, text: string, kind: 'removed' | 'note') => {
    const cover = coverOf(at, at);
    const block = cover?.isBlock ?? false;
    const widget = new ReviewWidget(text, kind, block, hidden && state);
    drawn.push(Decoration.widget({ widget, side: -1, block }).range(cover?.from ?? at));
  };
  for (const change of changes) {
    const className = `review-added${change.id === current ? ' review-current' : ''}`;
    let at = change.from;
    for (const { kind, text } of compareWords(change.oldText, change.newText)) {
      if (kind === 'removed') {
        // Line breaks at its edges would only leave empty lines.
        if (text.trim() !== '') add(at, text.trim(), 'removed');
        continue;
      }
      if (kind === 'added') {
        const mark = Decoration.mark({ class: className });
        if (text !== '') drawn.push(mark.range(at, at + text.length));
        // A table or an equation is drawn in place of its code, so it cannot turn green.
        const cover = coverOf(at, at);
        if (cover?.isBlock) add(at, 'Changed by the assistant', 'note');
      }
      at += text.length;
    }
  }
  return RangeSet.of(drawn, true);
}

/** Draws the marks again when something is different, also when the view is switched. */
const marksField = StateField.define<DecorationSet>({
  create: drawReview,
  update: (value, transaction) =>
    transaction.docChanged || transaction.effects.length > 0
      ? drawReview(transaction.state)
      : value,
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * Shows the changes.
 *
 * @param onDecide Called when the user keeps or undoes the current change.
 */
export function reviewMarks(onDecide: (isKept: boolean) => void): Extension {
  const button = (label: string, isKept: boolean) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('mousedown', (event) => event.preventDefault());
    element.addEventListener('click', () => onDecide(isKept));
    return element;
  };
  // One function for all changes: the editor keeps the buttons as long as it is the same. New
  // buttons between pressing and releasing the mouse button would lose the click.
  const create = () => {
    const dom = document.createElement('div');
    dom.className = 'reference-actions review-actions';
    dom.append(button('Keep', true), button('Undo', false));
    return { dom };
  };
  return [
    reviewField,
    marksField,
    // Undoing an edit also brings back the marks that it has removed.
    invertedEffects.of(({ startState, state }) => {
      const before = startState.field(reviewField);
      const isSame = before.changes.length === state.field(reviewField).changes.length;
      return isSame ? [] : [setReview.of(before)];
    }),
    showTooltip.compute([reviewField], (state) => {
      const { changes, isShown, current } = state.field(reviewField);
      const change = isShown && changes.find(({ id }) => id === current);
      if (!change) return null;
      return { pos: change.from, above: true, create };
    }),
  ];
}
