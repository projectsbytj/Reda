/**
 * Notes in the editor: in the visual view a card beside or below the text, in the code view a
 * light background behind the comment.
 *
 * The comment in the file is the only place where a note is kept. A card is a field for it, and
 * every letter goes there at once, so undo, saving and other programs work as for the text.
 */

import { isolateHistory } from '@codemirror/commands';
import {
  Annotation,
  ChangeSet,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  Transaction,
  type Extension,
  type Range as DecorationRange,
  type TransactionSpec,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  runScopeHandlers,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  addNote,
  ASSISTANT_AUTHOR,
  changeNote,
  cleanNoteText,
  findNotes,
  keepNotes,
  MAX_NOTE_LENGTH,
  notesOn,
  placeOfNote,
  readNotes,
  removeNote,
  scanLatex,
  splitNotes,
  type NoteAnswer,
  type PlacedNote,
  type Range,
  type TextChange,
  type TextEdit,
} from '@reda/core/browser';
import { hiddenRanges, isRuled, pickFigureAt, visualNodes } from './visualView.ts';

/** Marks edits of the notes themselves, which need no repair. */
const noteEdit = Annotation.define<boolean>();
/** Tells the app that some notes were deleted together with their text. */
export const notesRemoved = StateEffect.define<number>();
/** Puts the cards beside the text, or below their paragraphs. */
const setBeside = StateEffect.define<boolean>();

/** From this width on, there is room for cards beside the text. Keep it like in styles.css. */
const BESIDE_REM = 62;

/** What a card shows. */
interface Card {
  /** Which note of the text it is. Its id changes while the user is writing. */
  index: number;
  author: string;
  text: string;
  answers: NoteAnswer[];
  /** The words that the note was written for, if they are not marked in the text. */
  quote: string | null;
  /** Why they are not marked: they are drawn as a picture, or are not there anymore. */
  isChanged: boolean;
  isActive: boolean;
  isBeside: boolean;
}

/** The parts of a card that change. */
interface Shown {
  card: Card;
  head: HTMLElement;
  quote: HTMLButtonElement;
  field: HTMLTextAreaElement;
  answers: HTMLElement;
}

class CardWidget extends WidgetType {
  readonly #card: Card;
  readonly #key: string;
  static readonly #shown = new WeakMap<HTMLElement, Shown>();

  constructor(card: Card) {
    super();
    this.#card = card;
    this.#key = JSON.stringify(card);
  }

  override eq(other: CardWidget): boolean {
    return other.#key === this.#key;
  }

  override get estimatedHeight(): number {
    return this.#card.isBeside ? 0 : 80;
  }

  override toDOM(view: EditorView): HTMLElement {
    const place = document.createElement('div');
    const element = document.createElement('section');
    const head = document.createElement('span');
    const done = document.createElement('button');
    const quote = document.createElement('button');
    const field = document.createElement('textarea');
    const answers = document.createElement('div');
    const top = document.createElement('div');
    element.className = 'v-note';
    top.className = 'v-note-head';
    done.type = 'button';
    done.textContent = 'Done';
    done.title = 'Remove this note. Ctrl+Z brings it back.';
    quote.type = 'button';
    quote.className = 'v-note-quote';
    field.rows = 1;
    field.maxLength = MAX_NOTE_LENGTH;
    field.placeholder = 'Write a note';
    field.setAttribute('aria-label', 'Note');
    top.append(head, done);
    element.append(top, quote, field, answers);
    place.append(element);

    const shown: Shown = { card: this.#card, head, quote, field, answers };
    CardWidget.#shown.set(place, shown);
    const current = () => findNotes(textOf(view.state))[shown.card.index];
    done.addEventListener('mousedown', (event) => event.preventDefault());
    done.addEventListener('click', () => {
      const note = current();
      if (note) deleteNote(view, note);
      view.focus();
    });
    quote.addEventListener('click', () => {
      const note = current();
      if (note) selectWords(view, note);
    });
    element.addEventListener('mousedown', (event) => {
      if (event.target === field || quote.contains(event.target as Node)) return;
      event.preventDefault();
      if (event.target === done) return;
      const note = current();
      if (note) selectWords(view, note);
    });
    const write = () => {
      const note = current();
      const edit = note && changeNote(textOf(view.state), note, { text: field.value });
      // As typing, so that one step of undo takes back a few words and not one letter.
      if (edit) dispatchNote(view, edit.changes, 'input.type.note');
    };
    field.addEventListener('input', (event) => {
      // Accents and Asian letters arrive in steps; the last one brings the finished text.
      if (!(event as InputEvent).isComposing) write();
    });
    field.addEventListener('compositionend', write);
    field.addEventListener('keydown', (event) => pressKey(view, event));
    field.addEventListener('blur', () => {
      // A moment later, because the card may only be on its way to another place.
      setTimeout(() => {
        const isLeft = document.hasFocus() && document.activeElement !== field;
        if (!isLeft || !field.isConnected || field.value.trim() !== '') return;
        const note = current();
        if (note?.text.trim() === '' && note.answers.length === 0) deleteNote(view, note);
      });
    });
    this.#show(place, shown);
    return place;
  }

  /** Changes the card instead of replacing it, so that the field keeps its cursor. */
  override updateDOM(place: HTMLElement, view: EditorView): boolean {
    const shown = CardWidget.#shown.get(place);
    if (!shown) return false;
    this.#show(place, shown);
    view.requestMeasure();
    return true;
  }

  /** The card handles its own clicks and keys. */
  override ignoreEvent(): boolean {
    return true;
  }

  #show(place: HTMLElement, shown: Shown): void {
    const { index, author, text, answers, quote, isChanged, isActive, isBeside } = this.#card;
    shown.card = this.#card;
    place.className = isBeside ? 'v-note-place v-note-beside' : 'v-note-place';
    place.dataset['note'] = String(index);
    place.classList.toggle('v-note-active', isActive);
    shown.head.textContent = author;
    shown.quote.hidden = quote === null;
    shown.quote.textContent = isChanged ? `The text has changed. It was: ${quote}` : (quote ?? '');
    // What the user is typing stays as it is; undo, for example, changes it from outside.
    if (cleanNoteText(shown.field.value) !== text) shown.field.value = text;
    shown.answers.replaceChildren(
      ...answers.map((answer) => {
        const element = document.createElement('div');
        const name = document.createElement('div');
        const words = document.createElement('div');
        element.className = 'v-note-answer';
        element.classList.toggle('v-note-assistant', answer.author === ASSISTANT_AUTHOR);
        name.className = 'v-note-head';
        name.textContent = answer.author;
        words.textContent = answer.text;
        element.append(name, words);
        return element;
      }),
    );
  }
}

const textOf = (state: EditorState) => state.doc.toString();

/** Changes a note without moving the cursor of the text. */
function dispatchNote(
  view: EditorView,
  changes: TextChange[],
  userEvent: string,
  more: Pick<TransactionSpec, 'selection' | 'effects'> = {},
  isOwnStep = false,
): void {
  view.dispatch({
    ...more,
    changes,
    userEvent,
    annotations: [
      noteEdit.of(true),
      isRuled.of(true),
      ...(isOwnStep ? [isolateHistory.of('full')] : []),
    ],
  });
}

/** Removes a note, as one step for undo. */
function deleteNote(view: EditorView, note: PlacedNote): void {
  const edit = removeNote(textOf(view.state), note);
  dispatchNote(view, edit.changes, 'delete.note', {}, true);
}

/** Keys in the field of a card. */
function pressKey(view: EditorView, event: KeyboardEvent): void {
  if (event.isComposing) return;
  const isCommand = event.ctrlKey || event.metaKey;
  if (event.key === 'Escape' || (event.key === 'Enter' && isCommand)) {
    event.preventDefault();
    event.stopPropagation();
    view.focus();
    return;
  }
  // Undo, saving and the other commands are those of the editor. The rest belongs to the field.
  const isOwn = /^(?:[acvxbi]|Arrow.*|Backspace|Delete|Home|End|Enter|Insert)$/i.test(event.key);
  if (!isCommand || (isOwn && !event.altKey)) return;
  if (runScopeHandlers(view, event, 'editor')) event.preventDefault();
}

/** True if the visual view draws something in place of these words. */
function isDrawn(state: EditorState, { from, to }: Range): boolean {
  return visualNodes(state).some(
    (node) =>
      node.from < to &&
      from < node.to &&
      (((node.kind === 'figure' || node.kind === 'table') &&
        !(node.caption && node.caption.from <= from && to <= node.caption.to)) ||
        ((node.kind === 'math' || node.kind === 'chip' || node.kind === 'frame') &&
          node.from <= from &&
          to <= node.to)),
  );
}

/** Goes from a card to its place in the text. */
function selectWords(view: EditorView, note: PlacedNote): void {
  const { from, to } = placeOfNote(note);
  const { state } = view;
  view.focus();
  if (note.words && isDrawn(state, note.words)) {
    if (!pickFigureAt(view, from)) view.dispatch({ selection: { anchor: from } });
  } else view.dispatch({ selection: { anchor: from, head: to } });
  view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'nearest', yMargin: 40 }) });
}

interface NotesState {
  notes: PlacedNote[];
  isBeside: boolean;
  /** Which notes are about the words at the cursor. */
  active: string;
  decorations: DecorationSet;
}

/** Notes about the words at the cursor. */
function activeNotes(state: EditorState, notes: readonly PlacedNote[]): number[] {
  const { from, to } = state.selection.main;
  return notes.flatMap(({ words }, index) =>
    words && words.from <= from && to <= words.to ? [index] : [],
  );
}

function drawNotes(state: EditorState, notes: PlacedNote[], isBeside: boolean): NotesState {
  const active = activeNotes(state, notes);
  const { doc } = state;
  const decorations: DecorationRange<Decoration>[] = [];
  notes.forEach((note, index) => {
    const { words, block, quote } = note;
    const isActive = active.includes(index);
    const isMarked = words !== null && !isDrawn(state, words);
    if (isMarked) {
      const className = `v-note-words${isActive ? ' v-note-words-active' : ''}`;
      const attributes = { class: className, 'data-note': String(index) };
      decorations.push(Decoration.mark({ attributes }).range(words.from, words.to));
    } else if (quote === null && block) {
      const last = doc.lineAt(block.to).number;
      for (let line = doc.lineAt(block.from).number; line <= last; line++)
        decorations.push(Decoration.line({ class: 'v-note-lines' }).range(doc.line(line).from));
    }
    const widget = new CardWidget({
      index,
      author: note.author,
      text: note.text,
      answers: note.answers,
      quote: isMarked ? null : quote,
      isChanged: quote !== null && words === null,
      isActive,
      isBeside,
    });
    const at = isBeside
      ? doc.lineAt(block?.from ?? note.from).from
      : doc.lineAt(block?.to ?? note.to).to;
    decorations.push(
      // Below the picture of a figure, which has the side 1.
      Decoration.widget({ widget, block: true, side: isBeside ? -2 : 2 }).range(at),
    );
  });
  return {
    notes,
    isBeside,
    active: active.join(),
    decorations: Decoration.set(decorations, true),
  };
}

const notesState = StateField.define<NotesState>({
  create: (state) => drawNotes(state, findNotes(textOf(state)), false),
  update(value, transaction) {
    const { state, docChanged } = transaction;
    let { isBeside } = value;
    for (const effect of transaction.effects) if (effect.is(setBeside)) isBeside = effect.value;
    const notes = docChanged ? findNotes(textOf(state)) : value.notes;
    if (notes.length === 0 && value.notes.length === 0) return { ...value, isBeside };
    const isSame =
      !docChanged &&
      isBeside === value.isBeside &&
      activeNotes(state, notes).join() === value.active;
    return isSame ? value : drawNotes(state, notes, isBeside);
  },
  provide: (field) => [
    EditorView.decorations.from(field, ({ decorations }) => decorations),
    EditorView.editorAttributes.compute([field], (state): Record<string, string> => {
      const { notes, isBeside } = state.field(field);
      return isBeside && notes.length > 0 ? { class: 'cm-notes-beside' } : {};
    }),
  ],
});

/** Watches how much room there is beside the text. */
const measureRoom = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.measure(view);
    }

    update({ view, geometryChanged }: ViewUpdate): void {
      if (geometryChanged) this.measure(view);
    }

    measure(view: EditorView): void {
      view.requestMeasure({
        key: this,
        read: () =>
          view.scrollDOM.clientWidth >=
          BESIDE_REM * parseFloat(getComputedStyle(document.documentElement).fontSize),
        write: (isBeside) => {
          if (view.state.field(notesState, false)?.isBeside === isBeside) return;
          // Not while the editor is still writing this measurement.
          queueMicrotask(() => {
            if (view.dom.isConnected) view.dispatch({ effects: setBeside.of(isBeside) });
          });
        },
      });
    }
  },
);

/** The card of a note on the page. */
const cardOf = (view: EditorView, index: number) =>
  view.dom.querySelector<HTMLElement>(`.v-note-place[data-note="${index}"] .v-note`);

/** Notes that were cut or pasted a moment ago, for the edit that follows at once. */
let pasted: string[] = [];
let isCutting = false;

const movedNotes: Extension = [
  EditorView.domEventHandlers({
    cut: () => {
      isCutting = true;
      queueMicrotask(() => (isCutting = false));
      return false;
    },
    click: (event, view) => {
      const mark = event.target instanceof Element ? event.target.closest('.v-note-words') : null;
      const index = mark?.getAttribute('data-note');
      if (index) cardOf(view, Number(index))?.scrollIntoView({ block: 'nearest' });
      return false;
    },
  }),
  // Before the filter of the visual view, which would write a "%" as text.
  EditorView.clipboardInputFilter.of((text) => {
    const { text: rest, notes } = splitNotes(text.replaceAll('\r\n', '\n'));
    if (notes.length === 0) return text;
    pasted = notes;
    queueMicrotask(() => (pasted = []));
    return rest;
  }),
  Prec.low(
    EditorView.clipboardOutputFilter.of((text, state) =>
      isCutting ? notesOn(textOf(state), state.selection.main) + text : text,
    ),
  ),
];

/**
 * Keeps notes with their words when the text changes. The commands for lists and headings also
 * work in the code view, so this does too, but typing there is left alone.
 */
const followText = EditorState.transactionFilter.of((transaction) => {
  const isEdit = ['input', 'delete', 'move'].some((event) => transaction.isUserEvent(event));
  const isOther = ['input.review', 'input.formula'].some((event) => transaction.isUserEvent(event));
  if (!transaction.docChanged || !isEdit || isOther || transaction.annotation(noteEdit))
    return transaction;
  const { startState } = transaction;
  if (hiddenRanges(startState) === null && !transaction.annotation(isRuled)) return transaction;
  const text = textOf(startState);
  const notes = findNotes(text);
  const added = transaction.isUserEvent('input.paste') ? pasted : [];
  if (notes.length === 0 && added.length === 0) return transaction;

  const changes: TextChange[] = [];
  transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    changes.push({ from, to, insert: inserted.toString() });
  });
  const repair = keepNotes(text, changes, added, notes);
  if (repair.changes.length === 0 && repair.removed === 0) return transaction;
  const set = ChangeSet.of(repair.changes, transaction.changes.newLength);
  const effects = StateEffect.mapEffects(transaction.effects, set);
  const isolated = transaction.annotation(isolateHistory);
  return {
    changes: transaction.changes.compose(set),
    // Behind a note that is put above the line of the cursor.
    selection: transaction.newSelection.map(set, 1),
    effects:
      repair.removed > 0 && !transaction.isUserEvent('delete.cut')
        ? [...effects, notesRemoved.of(repair.removed)]
        : effects,
    annotations: [isRuled.of(true), ...(isolated ? [isolateHistory.of(isolated)] : [])],
    scrollIntoView: transaction.scrollIntoView,
    userEvent: transaction.annotation(Transaction.userEvent)!,
  };
});

/** Everything for notes in the visual view. Put it before the visual view itself. */
export const noteCards = (): Extension => [followText, movedNotes, notesState, measureRoom];

const NOTE_LINE = Decoration.line({ class: 'cm-note-line' });

/** Marks the lines of the notes in the code. */
const noteLines = StateField.define<DecorationSet>({
  create: drawLines,
  update: (value, { docChanged, state }) => (docChanged ? drawLines(state) : value),
  provide: (field) => EditorView.decorations.from(field),
});

function drawLines(state: EditorState): DecorationSet {
  const { doc } = state;
  const lines = readNotes(textOf(state)).flatMap(({ from, to }) => {
    const [first, last] = [doc.lineAt(from).number, doc.lineAt(to).number];
    return Array.from({ length: last - first + 1 }, (_, index) =>
      NOTE_LINE.range(doc.line(first + index).from),
    );
  });
  return Decoration.set(lines);
}

/** Goes on with the note on the next line, where a line without "% |" would be text. */
function breakNoteLine(view: EditorView): boolean {
  const { state } = view;
  const { head, empty } = state.selection.main;
  const line = state.doc.lineAt(head);
  const start = /^\s*% \| ?/.exec(line.text)?.[0];
  if (!empty || start === undefined || head < line.from + start.length) return false;
  const isNote = readNotes(textOf(state)).some(({ from, to }) => from <= head && head <= to);
  if (!isNote) return false;
  view.dispatch(state.replaceSelection('\n% | '), { scrollIntoView: true, userEvent: 'input' });
  return true;
}

/** Everything for notes in the code view. */
export const noteCode = (): Extension => [
  followText,
  noteLines,
  Prec.high(keymap.of([{ key: 'Enter', run: breakNoteLine }])),
];

/**
 * Adds a note on the selected words, or on the whole paragraph, and goes to its card.
 *
 * @param place The words, if they are not the selection of the editor, as in a cell of a table.
 * @returns False if a note is not possible here.
 */
export function writeNoteOn(view: EditorView, author: string, place?: Range): boolean {
  const text = textOf(view.state);
  const range = place ?? view.state.selection.main;
  const added = addNote(text, range, author, scanLatex(text));
  if (!added) return false;
  const { changes } = added.edit satisfies TextEdit;
  const length = changes[0]!.insert.length;
  const isCode = hiddenRanges(view.state) === null;
  // In the code, at the end of the line for the text. A selection would be replaced by typing.
  const anchor = isCode ? added.at + length - 1 : Math.max(range.to, added.at) + length;
  dispatchNote(view, changes, 'input.note', { selection: { anchor } }, true);
  if (isCode) {
    // The line already has its "|", and the space makes it easier to read.
    dispatchNote(view, [{ from: anchor, to: anchor, insert: ' ' }], 'input.type.note', {
      selection: { anchor: anchor + 1 },
      effects: EditorView.scrollIntoView(anchor, { y: 'nearest' }),
    });
    view.focus();
    return true;
  }
  const index = findNotes(textOf(view.state)).findIndex(({ from }) => from === added.at);
  openCard(view, index, true);
  return true;
}

/** Scrolls to a card, and puts the cursor in it. */
function openCard(view: EditorView, index: number, canWrite: boolean): void {
  const place = view.state.field(notesState, false)?.notes[index];
  if (!place) return;
  view.dispatch({
    effects: EditorView.scrollIntoView(placeOfNote(place).from, { y: 'nearest', yMargin: 80 }),
  });
  const show = () => {
    const card = cardOf(view, index);
    card?.scrollIntoView({ block: 'nearest' });
    if (canWrite) card?.querySelector('textarea')?.focus({ preventScroll: true });
    return card !== null;
  };
  // Usually at once, so that no letter typed now goes into the text. Far away from the place on
  // screen, the card is only there after the editor has drawn that part.
  if (show()) return;
  view.requestMeasure({ read: () => null, write: () => requestAnimationFrame(show) });
}

/**
 * Shows a note with its words.
 *
 * @param isWanted Chooses the note.
 * @returns False if there is none.
 */
export function showNote(view: EditorView, isWanted: (note: PlacedNote) => boolean): boolean {
  const notes = findNotes(textOf(view.state));
  const index = notes.findIndex(isWanted);
  const note = notes[index];
  if (!note) return false;
  if (hiddenRanges(view.state) === null) {
    view.dispatch({
      selection: { anchor: note.from, head: note.to },
      effects: EditorView.scrollIntoView(note.from, { y: 'center' }),
    });
    view.focus();
    return true;
  }
  selectWords(view, note);
  openCard(view, index, false);
  return true;
}

/** Removes a note. Returns false if it is not there anymore. */
export function removeNoteOf(view: EditorView, id: string): boolean {
  const note = findNotes(textOf(view.state)).find((entry) => entry.id === id);
  if (!note) return false;
  deleteNote(view, note);
  // So that Ctrl+Z works after a click in the list.
  view.focus();
  return true;
}
