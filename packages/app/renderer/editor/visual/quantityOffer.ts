/**
 * The small button that appears after typing something like "5 Nm": "Write as 5 N m".
 *
 * Nothing happens by itself. The button waits until the user pauses, and it goes away with the
 * next letter, a click elsewhere or Escape. While it is there, Tab does the same as a click; at
 * any other time, Tab keeps its normal meaning.
 */

import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, showTooltip, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import {
  findTypedQuantity,
  insertQuantity,
  QuantityProblem,
  readCharacters,
  type LatexNode,
  type QuantityEdit,
  type TypedQuantity,
} from '@reda/core/browser';
import { factsOf } from '../documentFacts.ts';
import { hasQuantityBox, writeQuantity, type QuantityActions } from './quantityEditor.ts';

/** How long the user must pause, so that the button never flickers during normal typing. */
const PAUSE_MS = 450;
/** Where the choice "not again" is remembered. */
const OFF_KEY = 'reda.noQuantityOffer';

const reveal = StateEffect.define();
const dismiss = StateEffect.define();

interface Offer extends TypedQuantity {
  isShown: boolean;
}

/** True if the user does not want the button anymore. */
export const isOfferOff = (): boolean => localStorage.getItem(OFF_KEY) !== null;

/** Switches the button off for good, or on again. */
export function setOfferOff(isOff: boolean): void {
  if (isOff) localStorage.setItem(OFF_KEY, 'yes');
  else localStorage.removeItem(OFF_KEY);
}

/**
 * Creates the button.
 *
 * @param nodesOf The parts of the text, as the visual view sees them.
 */
export function quantityOffer(
  nodesOf: (state: EditorState) => LatexNode[],
  actions: Pick<QuantityActions, 'ruled'>,
): Extension {
  const editOf = (state: EditorState, { range, fields }: Offer): QuantityEdit | null => {
    const { units } = factsOf(state);
    const edit = insertQuantity(state.doc.toString(), range, fields, units);
    return edit instanceof QuantityProblem ? null : edit;
  };

  const accept = (view: EditorView, offer: Offer) => {
    const edit = editOf(view.state, offer);
    if (!edit) return;
    // The cursor stays behind a space or full stop that was typed already.
    const { head } = view.state.selection.main;
    const cursor = (edit.cursor ?? 0) + Math.max(head - offer.range.to, 0);
    writeQuantity(view, { ...edit, cursor }, actions);
    view.focus();
  };

  const offers = StateField.define<Offer | null>({
    create: () => null,
    update(value, transaction) {
      const { state, docChanged, effects, selection } = transaction;
      if (effects.some((effect) => effect.is(dismiss))) return null;
      if (docChanged) {
        const { main, ranges } = state.selection;
        if (!transaction.isUserEvent('input.type') || !main.empty || ranges.length > 1) return null;
        if (isOfferOff()) return null;
        const { fonts, units } = factsOf(state);
        const found = findTypedQuantity(
          state.doc.toString(),
          main.head,
          units,
          nodesOf(state),
          (code) => readCharacters(code, fonts),
        );
        // Going on from "5 N" to "5 Nm" changes the button at once.
        const isSame = value?.isShown === true && value.range.from === found?.range.from;
        return found && { ...found, isShown: isSame };
      }
      if (selection && !selection.eq(transaction.startState.selection)) return null;
      return value && effects.some((effect) => effect.is(reveal))
        ? { ...value, isShown: true }
        : value;
    },
    provide: (field) =>
      showTooltip.compute([field], (state) => {
        const offer = state.field(field);
        if (!offer?.isShown || hasQuantityBox(state)) return null;
        const shown = editOf(state, offer)?.shown;
        if (!shown) return null;
        return {
          pos: offer.range.from,
          above: true,
          create: (view) => ({ dom: createOffer(view, shown, () => accept(view, offer)) }),
        };
      }),
  });

  /** Shows the button after a pause. */
  const timer = ViewPlugin.fromClass(
    class {
      #wait: ReturnType<typeof setTimeout> | undefined;

      update({ state, view, docChanged }: ViewUpdate): void {
        if (!docChanged) return;
        clearTimeout(this.#wait);
        const offer = state.field(offers);
        if (!offer || offer.isShown) return;
        this.#wait = setTimeout(() => {
          if (view.hasFocus && view.state.field(offers, false)) {
            view.dispatch({ effects: reveal.of(null) });
          }
        }, PAUSE_MS);
      }

      destroy(): void {
        clearTimeout(this.#wait);
      }
    },
  );

  const shownOffer = ({ state }: EditorView) => {
    const offer = state.field(offers);
    return offer?.isShown ? offer : null;
  };

  return [
    offers,
    timer,
    keymap.of([
      {
        key: 'Tab',
        run: (view) => {
          const offer = shownOffer(view);
          if (offer) accept(view, offer);
          return offer !== null;
        },
      },
      {
        key: 'Escape',
        run: (view) => {
          if (!shownOffer(view)) return false;
          view.dispatch({ effects: dismiss.of(null) });
          return true;
        },
      },
    ]),
  ];

  function createOffer(view: EditorView, shown: string, onAccept: () => void): HTMLElement {
    const dom = document.createElement('div');
    dom.className = 'quantity-offer';
    const write = document.createElement('button');
    write.type = 'button';
    write.className = 'value-button';
    write.title = 'Keep the number and its unit together, with the right space between them';
    const key = document.createElement('kbd');
    key.textContent = 'Tab';
    write.append(`Write as ${shown}`, key);
    write.setAttribute('aria-label', `Write as ${shown}`);
    write.addEventListener('click', onAccept);
    const never = document.createElement('button');
    never.type = 'button';
    never.className = 'value-button';
    never.textContent = '×';
    never.title = 'Do not offer this again. Ctrl+K, then "Offer quantities", brings it back';
    never.setAttribute('aria-label', 'Do not offer this again');
    never.addEventListener('click', () => {
      setOfferOff(true);
      view.dispatch({ effects: dismiss.of(null) });
      view.focus();
    });
    for (const button of [write, never]) {
      button.addEventListener('mousedown', (event) => event.preventDefault());
    }
    dom.append(write, never);
    return dom;
  }
}
