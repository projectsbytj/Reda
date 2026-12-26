/**
 * The text editor: CodeMirror 6, set up for Reda as a code view and a visual view.
 *
 * It only knows about text and marks. Saving and compiling are decided elsewhere.
 */

import { isolateHistory } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { lintGutter, setDiagnostics, type Diagnostic as EditorMark } from '@codemirror/lint';
import { openSearchPanel, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup, EditorView, minimalSetup } from 'codemirror';
import {
  addImages,
  changeReference,
  citationPlace,
  conflictingPackage,
  contextAt,
  escapeText,
  findDoi,
  endOf,
  enter,
  isCode,
  findChanges,
  findWord,
  insertCitation,
  insertFigure,
  insertFloat,
  insertFormula,
  locateFix,
  insertReference,
  insertPlot,
  insertQuantity,
  insertEmptyQuantity,
  QuantityProblem,
  insertTable,
  keepCharacters,
  setVersionOf,
  parseCells,
  pasteFormatted,
  plainCells,
  readDraft,
  readPasted,
  readReference,
  replaceVisible,
  scanLatex,
  setFigureImage,
  setHeading,
  setPartImage,
  textPosition,
  toggleList,
  toggleStyle,
  type AiChange,
  type Bibliography,
  type DataFile,
  type FigureNode,
  type AddedCode,
  type CodeResult,
  insertListing,
  isCodeFile,
  setListingFile,
  type PlotOptions,
  type Diagnostic,
  type ImageResult,
  type KnownDocument,
  type LatexNode,
  type ListName,
  type Pasted,
  type PlacedTarget,
  type QuickFix,
  type Range,
  type SavedImage,
  type TextContext,
  type TextEdit,
  type TextStyle,
  type ValueDraft,
  type WordInPdf,
} from '@reda/core/browser';
import { readClipboardTree } from './clipboardTree.ts';
import { completions } from './completions.ts';
import {
  factsOf,
  knowledgeField,
  mainFileOf,
  pasteSettingsOf,
  setKnowledge,
  type DocumentFacts,
} from './documentFacts.ts';
import type { InsertKind } from './insertCommands.ts';
import { versionMarks } from './versionMarks.ts';
import { reviewField, reviewMarks, setReview } from './reviewMarks.ts';
import { quantityEditor, writeQuantity } from './visual/quantityEditor.ts';
import { draftOf, valueButton } from './valueButton.ts';
import { documentHost } from './visual/documentHost.ts';
import { dropPlaceAt } from './visual/dropPlace.ts';
import { CodeStore } from './visual/codeStore.ts';
import { CODE_FILES } from './visual/listingControls.ts';
import { listingHost } from './visual/listingWidget.ts';
import { chooseImage } from './visual/figureControls.ts';
import { figureHost } from './visual/figureWidget.ts';
import { PictureStore } from './visual/pictures.ts';
import {
  noteCards,
  noteCode,
  notesRemoved,
  removeNoteOf,
  showNote,
  writeNoteOn,
} from './visual/noteCards.ts';
import {
  openFormulaAt,
  figureOfElement,
  pickPart,
  isRuled,
  pickedFigure,
  pickedPlace,
  pickFigureAt,
  revealCodeAt,
  startQuantity,
  startQuantityAt,
  toTransaction,
  visualNodes,
  visualView,
} from './visual/visualView.ts';

/** The two ways to look at the same text. */
export type EditorMode = 'code' | 'visual';

/** What the formatting buttons do. */
export type FormatCommand =
  | { kind: 'heading'; level: number | null }
  | { kind: 'style'; style: TextStyle }
  | { kind: 'list'; name: ListName }
  | { kind: 'formula'; display: boolean }
  | { kind: 'paragraph' }
  | { kind: 'line-break' };

/**
 * Replaces a pasted DOI with a citation. Returns false if the user has changed or removed it
 * in the meantime.
 */
export type ReplaceDoi = (key: string, bibliography: Bibliography | null) => boolean;

/**
 * Shows saved images in a figure, with a limit for the height of tall ones. Returns false if the
 * user has removed the figure in the meantime.
 */
export type ShowImages = (images: SavedImage[]) => boolean;

/** What the editor reports to the app. */
export interface EditorEvents {
  /** The user changed the text. */
  onEdit: () => void;
  /** The text is different, by the user or because another file was opened. */
  onText: (text: string) => void;
  /** The user selected something else. */
  onSelection: () => void;
  /** The user wants to see the settings of the document. */
  onSettings: () => void;
  /**
   * The user wants to choose a target or a source.
   *
   * @param replaced The reference or citation to change; null to insert a new one.
   */
  onPick: (kind: 'reference' | 'citation', replaced: Range | null) => void;
  /** The user wants to see what a reference points to. */
  onGoToTarget: (target: PlacedTarget) => void;
  /**
   * The user wants to see the values of the report.
   *
   * @param shown The selected number to make a value of, or the command of a value; null for
   *   all of them.
   */
  onValues: (shown: ValueDraft | string | null) => void;
  /** The user keeps or undoes the change by an assistant that is marked now. */
  onDecide: (isKept: boolean) => void;
  /** The user has typed in changes by an assistant, or has taken back a decision. */
  onReview: () => void;
  /** The user wants to see the list of symbols. */
  onSymbols: () => void;
  /** The user wants to write a note. */
  onNote: () => void;
  /** Notes were deleted together with their text. */
  onNotesRemoved: (count: number) => void;
  /** Something could not be inserted, because the document has no text yet. */
  onNoPlace: () => void;
  /** The user pressed Ctrl+S. */
  onSave: () => void;
  /** The user wants to see the cursor's place in the PDF. */
  onShowInPdf: () => void;
  /** The user pressed the keys for the other view. */
  onSwitchMode: () => void;
  /** True when the open file is a document, so that it can have tables. */
  isDocument: () => boolean;
  /** The user pasted a DOI. The text shows it until `replace` puts a citation there. */
  onDoi: (doi: string, replace: ReplaceDoi) => void;
  /** Text with formatting was pasted, and something is different from the original. */
  onPasteReport: (message: string | null) => void;
  /** The user pasted or dropped images. */
  onImages: (images: File[]) => void;
  /** A data file was dropped or chosen, for a table or a plot. */
  onData: (file: File) => void;
  /** Files with program code were dropped or chosen. */
  onCode: (files: File[]) => void;
  /** The user chose another file for program code that is there already. */
  onListingFile: (file: File, show: (added: AddedCode) => boolean) => void;
  /** Shows a file with program code in the file manager. */
  onShowCode: (path: string) => void;
  /** Reads lines of a file with program code of the open document. */
  readCode: (path: string, first: number, last: number | null) => Promise<CodeResult>;
  /** The user chose images for a figure that is there already. */
  onFigureImages: (images: File[], show: ShowImages) => void;
  /** Something that the user has to know, and that may stay until it was read. */
  onMessage: (message: string) => void;
  /** Reads an image of the open document. */
  readImage: (path: string) => Promise<ImageResult>;
  /** The formatting at the cursor changed; null in the code view. */
  onContext: (context: TextContext | null) => void;
}

/** Colours come from styles.css, so light and dark mode need no separate themes. */
const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', backgroundColor: 'var(--background)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-code)',
    fontSize: '14px',
    lineHeight: '1.6',
  },
  '.cm-gutters': {
    color: 'var(--muted-foreground)',
    backgroundColor: 'var(--background)',
    border: 'none',
  },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in oklab, var(--accent) 45%, transparent)',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--selection)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--selection)' },
  '.cm-panels, .cm-tooltip': {
    color: 'var(--foreground)',
    backgroundColor: 'var(--muted)',
    borderColor: 'var(--border)',
  },
  '.cm-textfield': { backgroundColor: 'var(--background)', borderColor: 'var(--input)' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--secondary)' },
  '.cm-diagnostic': { maxWidth: '32rem', whiteSpace: 'pre-wrap' },
  // A clear red line under the error, instead of CodeMirror's faint default.
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--destructive)',
    textUnderlineOffset: '4px',
  },
  '.cm-lintRange-warning': {
    backgroundImage: 'none',
    textDecoration: 'underline dotted var(--warning)',
    textUnderlineOffset: '4px',
  },
  '.cm-lintRange-info': { backgroundImage: 'none' },
});

const colours = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword], color: 'var(--code-command)' },
  { tag: [tags.atom, tags.string], color: 'var(--code-argument)' },
  { tag: tags.comment, color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: [tags.special(tags.variableName), tags.number], color: 'var(--code-math)' },
  { tag: tags.bracket, color: 'var(--code-bracket)' },
]);

/** Everything that only the code view has. */
const codeView: Extension = [
  noteCode(),
  basicSetup,
  StreamLanguage.define(stex),
  syntaxHighlighting(colours),
  lintGutter(),
  EditorView.contentAttributes.of({ 'aria-label': 'LaTeX code' }),
];

const extensionsOf: Record<EditorMode, Extension> = {
  code: codeView,
  // The notes come first, so that they see an edit after the rules of the visual view.
  visual: [noteCards(), visualView(), minimalSetup, keymap.of(searchKeymap)],
};

/** The images in pasted or dropped data. PDF drawings count too. */
function imagesIn(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter(
    ({ type }) => type.startsWith('image/') || type === 'application/pdf',
  );
}

/**
 * The formatted text in pasted data, or null if there is only plain text. "Paste as plain text"
 * (Ctrl+Shift+V) never has HTML.
 */
function formattedIn(data: DataTransfer | null): Pasted | null {
  const html = data?.getData('text/html');
  return html ? readPasted(readClipboardTree(html)) : null;
}

/**
 * The cells in pasted data, or null if it is not a table alone. Programs offer a table as HTML
 * too; without that, tabs are normal text.
 *
 * @param canFormat True if links and formulas in the cells can be kept in another way.
 */
function cellsIn(
  data: DataTransfer | null,
  pasted: Pasted | null,
  canFormat: boolean,
): string[][] | null {
  if (!data || !pasted || !/<table\b/i.test(data.getData('text/html'))) return null;
  const { blocks, source, hasFormatting } = pasted;
  if (source !== 'spreadsheet' && hasFormatting) {
    // With other text around it, the tabs of the table are not all there is.
    if (!blocks.every(({ kind }) => kind === 'table')) return null;
    const cells = plainCells(pasted);
    if (canFormat && !cells) return null;
    if (source === 'writer' && cells) return cells;
  }
  return parseCells(data.getData('text/plain'));
}

/** Removes the `backticks` from a title, for places that cannot show code. */
const plain = (text: string) => text.replaceAll('`', '');

/** The editor inside one element of the page. */
export class LatexEditor {
  readonly #view: EditorView;
  readonly #extensions: Extension;
  readonly #events: EditorEvents;
  readonly #modeSlot = new Compartment();
  #mode: EditorMode = 'code';
  #context = '';
  /** True while text is loaded by the app, which is not an edit by the user. */
  #loading = false;
  /**
   * Places that something is about to be written to: pasted DOIs that are being looked up,
   * and figures that get another image. They move along when the text changes.
   */
  readonly #waiting = new Set<Range>();
  readonly #pictures: PictureStore;
  readonly #code: CodeStore;
  /** True while the keys for "paste as plain text" (Ctrl+Shift+V) are down. */
  #isPlainPaste = false;

  constructor(parent: HTMLElement, events: EditorEvents) {
    this.#events = events;
    this.#pictures = new PictureStore(events.readImage);
    this.#code = new CodeStore(events.readCode);
    this.#extensions = [
      // Before the keys of the views, because Enter chooses from an open list first.
      completions({
        isDocument: events.isDocument,
        insert: (kind) => this.insert(kind),
        apply: (view, edit) => view.dispatch(toTransaction(edit, 'input.complete')),
      }),
      knowledgeField,
      versionMarks,
      reviewMarks(events.onDecide),
      quantityEditor,
      valueButton(events.isDocument, events.onValues),
      keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            events.onSave();
            return true;
          },
        },
        {
          key: 'Mod-Alt-j',
          run: () => {
            events.onShowInPdf();
            return true;
          },
        },
        {
          key: 'Mod-Alt-v',
          run: () => {
            events.onSwitchMode();
            return true;
          },
        },
        {
          key: 'Mod-Shift-n',
          preventDefault: true,
          run: () => {
            if (!events.isDocument()) return false;
            events.onNote();
            return true;
          },
        },
        // The visual view has its own rules for the first two, which come before these.
        ...(
          [
            ['Mod-b', { kind: 'style', style: 'bold' }],
            ['Mod-i', { kind: 'style', style: 'italic' }],
            ['Mod-Shift-m', { kind: 'formula', display: true }],
            ['Mod-Shift-e', { kind: 'formula', display: false }],
          ] satisfies [string, FormatCommand][]
        ).map(([key, command]) => ({
          key,
          preventDefault: true,
          run: () => {
            if (!events.isDocument()) return false;
            this.format(command);
            return true;
          },
        })),
      ]),
      EditorView.domEventHandlers({
        keydown: (event) => {
          this.#isPlainPaste = event.shiftKey && event.key.toLowerCase() === 'v';
          return false;
        },
        paste: (event) => {
          if (this.#isPlainPaste) return false;
          const doi = findDoi(event.clipboardData?.getData('text/plain') ?? '');
          if (doi && events.isDocument() && this.#insertDoi(doi)) {
            event.preventDefault();
            return true;
          }
          const pasted = events.isDocument() ? formattedIn(event.clipboardData) : null;
          const cells = cellsIn(event.clipboardData, pasted, this.#mode === 'visual');
          if (cells && events.isDocument() && this.#insertTable(cells)) {
            event.preventDefault();
            return true;
          }
          const plainText = event.clipboardData?.getData('text/plain') ?? '';
          if (pasted && this.#insertFormatted(pasted, plainText)) {
            event.preventDefault();
            return true;
          }
          const images = imagesIn(event.clipboardData);
          // Word and Excel add a picture of the copied text. The text itself is wanted then.
          if (images.length === 0 || plainText) return false;
          event.preventDefault();
          const figure = pickedFigure(this.#view.state);
          if (figure === null) events.onImages(images);
          else this.#replaceImage(figure.from, figure.part, images[0]!);
          return true;
        },
        drop: (event, view) => {
          const images = imagesIn(event.dataTransfer);
          const data = [...(event.dataTransfer?.files ?? [])].find(({ name }) =>
            /\.[ct]sv$/i.test(name),
          );
          const code = [...(event.dataTransfer?.files ?? [])].filter(({ name }) =>
            isCodeFile(name),
          );
          const isOther = (data || code.length > 0) && events.isDocument();
          if (images.length === 0 && !isOther) return false;
          event.preventDefault();
          if (images.length === 0) {
            const anchor = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (anchor !== null) view.dispatch({ selection: { anchor } });
            if (data) events.onData(data);
            else events.onCode(code);
            return true;
          }
          const place = this.#mode === 'visual' ? dropPlaceAt(view, event) : null;
          const figure = place && figureOfElement(view, place.element);
          if (figure) {
            const { part, side } = place;
            if (side === 'middle') this.#replaceImage(figure.from, part, images[0]!);
            else this.#addImages(figure.from, part, side, images);
            return true;
          }
          const anchor = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (anchor !== null) view.dispatch({ selection: { anchor } });
          events.onImages(images);
          return true;
        },
      }),
      theme,
      figureHost.of({
        pictures: this.#pictures,
        replaceImage: (figure, part, image) => this.#replaceImage(figure, part, image),
        addImage: (figure, part) => this.#chooseBeside(figure, part),
      }),
      listingHost.of({
        files: this.#code,
        replaceFile: (listing, file) => this.#replaceCode(listing, file),
        showInFolder: events.onShowCode,
      }),
      documentHost.of({
        openSettings: events.onSettings,
        goToTarget: events.onGoToTarget,
        changeReference: ({ from, to }) => events.onPick('reference', { from, to }),
        openValue: events.onValues,
        addSource: ({ from, to }) => events.onPick('citation', { from, to }),
        tell: events.onMessage,
      }),
      EditorView.lineWrapping,
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !this.#loading) events.onEdit();
        if (update.docChanged) events.onText(update.state.doc.toString());
        if (update.selectionSet) events.onSelection();
        const { changes } = update.state.field(reviewField);
        const isReviewed = changes.length !== update.startState.field(reviewField).changes.length;
        if (isReviewed && !this.#loading) events.onReview();
        if (update.docChanged) {
          for (const range of this.#waiting) {
            range.from = update.changes.mapPos(range.from, 1);
            range.to = update.changes.mapPos(range.to, -1);
          }
        }
        const removed = update.transactions
          .flatMap(({ effects }) => effects)
          .reduce((sum, effect) => sum + (effect.is(notesRemoved) ? effect.value : 0), 0);
        if (removed > 0) events.onNotesRemoved(removed);
        this.#reportContext(update.state);
      }),
    ];
    this.#view = new EditorView({ parent, state: this.#createState('') });
  }

  /** The complete text. */
  get text(): string {
    return this.#view.state.doc.toString();
  }

  /** The selected part of the text. */
  get selection(): Range {
    const { from, to } = this.#view.state.selection.main;
    return { from, to };
  }

  /** The line of the cursor, counted from 1. */
  get line(): number {
    const { doc, selection } = this.#view.state;
    return doc.lineAt(selection.main.head).number;
  }

  /** Switches between the views. The text, the cursor and the undo history stay. */
  setMode(mode: EditorMode): void {
    if (mode === this.#mode) return;
    // Before the mode changes: this can finish a layout that is still being measured, which
    // reports the formatting at the cursor for the view that is on screen now.
    const top = this.#view.lineBlockAtHeight(this.#view.scrollDOM.scrollTop).from;
    this.#mode = mode;
    this.#view.dispatch({
      effects: [
        this.#modeSlot.reconfigure(extensionsOf[mode]),
        EditorView.scrollIntoView(top, { y: 'start', yMargin: 0 }),
      ],
    });
    this.#view.focus();
  }

  /** Runs a formatting button or shortcut. */
  format(command: FormatCommand): void {
    const view = this.#view;
    const { text } = this;
    const nodes = this.#mode === 'visual' ? visualNodes(view.state) : scanLatex(text);
    const { from, to } = view.state.selection.main;
    if (command.kind === 'paragraph' || command.kind === 'line-break') {
      this.#breakText(command.kind);
      return;
    }
    const edit =
      command.kind === 'heading'
        ? setHeading(text, nodes, from, command.level)
        : command.kind === 'style'
          ? toggleStyle(text, nodes, { from, to }, command.style)
          : command.kind === 'list'
            ? toggleList(text, nodes, { from, to }, command.name)
            : insertFormula(text, nodes, { from, to }, command.display);
    view.focus();
    if (!edit) return;
    // The braces keep an empty equation visible in the visual view. In code they are in the way.
    if (command.kind === 'formula' && this.#mode === 'code') {
      for (const change of edit.changes) change.insert = change.insert.replace('{}', '');
    }
    view.dispatch(toTransaction(edit, 'input'));
    if (command.kind === 'formula' && this.#mode === 'visual')
      openFormulaAt(view, view.state.selection.main.head);
  }

  /** Starts a new paragraph or line after the selection, like Enter and Shift+Enter. */
  #breakText(kind: 'paragraph' | 'line-break'): void {
    const view = this.#view;
    const { text } = this;
    const { to } = view.state.selection.main;
    const code = kind === 'paragraph' ? '\n\n' : '\\\\\n';
    const nodes = this.#mode === 'visual' ? visualNodes(view.state) : [];
    const at = textPosition(nodes, to);
    const edit =
      this.#mode === 'code' || isCode(nodes, to)
        ? { changes: [{ from: to, to, insert: code }], cursor: to + code.length }
        : kind === 'paragraph'
          ? enter(text, nodes, at)
          : replaceVisible(text, nodes, { from: at, to: at }, code);
    view.dispatch(toTransaction(edit, 'input'));
    view.focus();
  }

  /** Opens the panel to find and replace text. */
  find(): void {
    openSearchPanel(this.#view);
  }

  /** Numbers, labels and sources of the document, for the text of now. */
  get facts(): DocumentFacts {
    return factsOf(this.#view.state);
  }

  /** Tells the editor about the complete document after a compile. */
  setKnowledge(document: KnownDocument, openFile: string): void {
    this.#view.dispatch({ effects: setKnowledge.of({ document, openFile }) });
  }

  /** Inserts something from the menu at the cursor. */
  insert(kind: InsertKind): void {
    const view = this.#view;
    const { text } = this;
    const nodes = scanLatex(text);
    const { main } = view.state.selection;
    const block = (beforeCaption: string, afterCaption = '') =>
      this.#insertBlock(
        insertFloat(text, nodes, main, { beforeCaption, afterCaption, package: null }),
      ) || this.#events.onNoPlace();
    switch (kind) {
      case 'figure':
        chooseImage((images) => this.#events.onImages(images));
        break;
      case 'beside':
        this.#insertBeside();
        break;
      case 'data':
        chooseImage(([file]) => this.#events.onData(file!), '.csv,.tsv');
        break;
      case 'listing':
        chooseImage((files) => this.#events.onCode(files), CODE_FILES, true);
        break;
      case 'table': {
        const cells = Array.from({ length: 3 }, () => ['', '', '']);
        if (!this.#insertBlock(insertTable(text, nodes, main, cells))) this.#events.onNoPlace();
        break;
      }
      case 'reference':
      case 'citation':
        this.#events.onPick(kind, null);
        break;
      case 'value':
        this.#events.onValues(draftOf(view.state, true));
        break;
      case 'quantity':
        this.#insertQuantity(nodes);
        break;
      case 'footnote': {
        const from = this.#mode === 'visual' ? textPosition(nodes, main.to) : main.to;
        const cursor = from + '\\footnote{'.length;
        const changes = [{ from, to: from, insert: '\\footnote{}' }];
        view.dispatch(toTransaction({ changes, cursor }, 'input'));
        if (this.#mode === 'visual') revealCodeAt(view, cursor);
        view.focus();
        break;
      }
      case 'note':
        this.#events.onNote();
        break;
      case 'contents':
        block('\\tableofcontents');
        break;
      case 'symbols':
        this.#events.onSymbols();
        break;
      case 'page-break':
        block('\\newpage');
        break;
      case 'code':
        block('\\begin{verbatim}\n', '\n\\end{verbatim}');
        if (this.#mode === 'visual') revealCodeAt(view, view.state.selection.main.head);
        break;
      case 'equation':
        this.format({ kind: 'formula', display: true });
        break;
      case 'section':
      case 'subsection':
        this.format({ kind: 'heading', level: kind === 'section' ? 1 : 2 });
        break;
      case 'bullets':
      case 'numbers':
        this.format({ kind: 'list', name: kind === 'bullets' ? 'itemize' : 'enumerate' });
        break;
    }
  }

  /**
   * Opens the box for a number with a unit. A selected one, such as "5 Nm", is already in it.
   * In the code view, the command itself is written.
   */
  #insertQuantity(nodes: LatexNode[]): void {
    const view = this.#view;
    const { text } = this;
    const { main } = view.state.selection;
    const isInSettings = ({ kind, from, to }: LatexNode) =>
      kind === 'frame' && from <= main.head && main.head < to;
    if (nodes.some(isInSettings)) {
      this.#events.onNoPlace();
      return;
    }
    const draft = main.empty ? null : readDraft(text, nodes, main, false);
    const place = draft?.range ?? { from: main.to, to: main.to };
    const fields = { numbers: [draft?.number ?? ''], unit: draft?.unit ?? '' };
    if (this.#mode === 'visual') {
      if (startQuantityAt(view, main)) return;
      if (isCode(nodes, place.from)) {
        this.#events.onMessage('Put the cursor in the text first, and then insert the quantity.');
        return;
      }
      const from = draft ? place.from : textPosition(nodes, place.from);
      startQuantity(view, { from, to: Math.max(from, place.to) }, fields);
      return;
    }
    const { units } = this.facts;
    const written = draft && insertQuantity(text, place, fields, units);
    const isReady = written && !(written instanceof QuantityProblem);
    writeQuantity(view, isReady ? written : insertEmptyQuantity(text, place, units), {
      ruled: () => isRuled.of(true),
    });
    view.focus();
  }

  /**
   * Inserts a reference at the cursor, or changes one.
   *
   * @param replaced The reference to change, or null.
   */
  insertReference(target: PlacedTarget, replaced: Range | null): void {
    const view = this.#view;
    const { text } = this;
    const { byLabel, labels, hasEqref } = this.facts;
    const nodes = scanLatex(text);
    const { main } = view.state.selection;
    const isUsed = (label: string) => byLabel.has(label) || label in labels;
    const old = replaced && nodes.find((node) => node.from === replaced.from);
    const reference = old && readReference(text, old);
    const from = this.#mode === 'visual' ? textPosition(nodes, main.from) : main.from;
    const place = { from, to: Math.max(from, main.to) };
    const edit = reference
      ? changeReference(reference, target, isUsed)
      : insertReference(text, place, target, isUsed, hasEqref);
    view.dispatch(toTransaction(edit, 'input.complete'));
    view.focus();
  }

  /**
   * Cites a source at the cursor, or adds it to a citation.
   *
   * @param extended The citation that gets another source, or null.
   */
  insertSource(key: string, extended: Range | null): void {
    const view = this.#view;
    const { text } = this;
    const nodes = scanLatex(text);
    const { main } = view.state.selection;
    // Directly before the closing bracket, where a key is added to the list.
    const start = extended
      ? extended.to - 1
      : this.#mode === 'visual'
        ? textPosition(nodes, main.from)
        : main.from;
    const place = { from: start, to: extended ? start : Math.max(start, main.to) };
    const edit = insertCitation(text, nodes, place, key, null, place.to);
    view.dispatch(toTransaction(edit, 'input.complete'));
    view.focus();
  }

  /** Looks up a DOI and cites it at the cursor. */
  insertDoi(doi: string): void {
    this.#insertDoi(doi);
    this.#view.focus();
  }

  /** Shows a heading, figure, table or equation of the open file. */
  showTarget({ from, kind }: PlacedTarget): void {
    const view = this.#view;
    const position = Math.min(from, view.state.doc.length);
    const isFloat = kind === 'figure' || kind === 'part' || kind === 'table' || kind === 'listing';
    if (this.#mode !== 'visual') this.goToLine(view.state.doc.lineAt(position).number);
    else if (!isFloat || !pickFigureAt(view, position)) {
      const anchor = textPosition(visualNodes(view.state), position);
      view.dispatch({ selection: { anchor } });
      view.focus();
    }
    view.dispatch({ effects: EditorView.scrollIntoView(position, { y: 'center' }) });
  }

  /**
   * Inserts a figure near the cursor and puts the cursor in its caption.
   *
   * @param image Path of the image, as LaTeX needs it.
   * @param isTall Whether the image is higher than wide; its height gets a limit then.
   * @returns False when the document has no place for a figure yet.
   */
  insertFigure(image: string, isTall: boolean): boolean {
    const view = this.#view;
    const { text } = this;
    const edit = insertFigure(text, scanLatex(text), view.state.selection.main, image, isTall);
    return this.#insertBlock(edit);
  }

  /**
   * Inserts program code near the cursor and puts the cursor in its caption.
   *
   * @returns False when the document has no place for it yet.
   */
  insertListing(added: AddedCode): boolean {
    const { text } = this;
    const { state } = this.#view;
    const { byLabel, labels } = this.facts;
    const isUsed = (label: string) => byLabel.has(label) || label in labels;
    const { main } = state.selection;
    return this.#insertBlock(insertListing(text, scanLatex(text), main, added, isUsed));
  }

  /** The file that has to load the package listings first, or null if nothing is missing. */
  get listingsMissingIn(): string | null {
    // Reda adds the package itself to a file with its own settings.
    if (/^[ \t]*\\documentclass\b/m.test(this.text)) return null;
    const { state } = this.#view;
    if (pasteSettingsOf(state).packages.has('listings')) return null;
    return mainFileOf(state) ?? 'the main file';
  }

  /** Applies an edit that something outside the text has calculated, such as a panel. */
  apply(edit: TextEdit): void {
    this.#view.dispatch({
      ...toTransaction(edit, 'input.panel'),
      annotations: [isRuled.of(true), isolateHistory.of('full')],
      scrollIntoView: false,
    });
  }

  /**
   * Puts the selection in only one version, or in all of them with null.
   *
   * @returns False if that is not possible.
   */
  setVersion(version: string | null): boolean {
    const { text } = this;
    const { main } = this.#view.state.selection;
    const edit = setVersionOf(text, scanLatex(text), main, version);
    if (edit) this.apply(edit);
    // Typing now must not replace the text, and the marks are easier to see without it.
    if (edit) this.#view.dispatch({ selection: { anchor: this.#view.state.selection.main.from } });
    this.#view.focus();
    return edit !== null;
  }

  /** The changes by an assistant that are left, at their places of now. */
  get review(): AiChange[] {
    return findChanges(this.text, this.#view.state.field(reviewField).changes);
  }

  /**
   * Marks changes by an assistant.
   *
   * @param isShown False to only remember them until the user wants to see them.
   */
  setReview(changes: readonly AiChange[], isShown: boolean, current: string | null): void {
    const placed = findChanges(this.text, changes);
    this.#loading = true;
    this.#view.dispatch({ effects: setReview.of({ changes: placed, isShown, current }) });
    this.#loading = false;
  }

  /** Shows one of the changes. */
  showChange(id: string): void {
    const { changes } = this.#view.state.field(reviewField);
    const change = changes.find((entry) => entry.id === id);
    if (!change) return;
    this.#view.dispatch({
      effects: [
        setReview.of({ changes, isShown: true, current: id }),
        EditorView.scrollIntoView(change.from, { y: 'center' }),
      ],
    });
  }

  /** Decides about some changes. Undoing brings the old text back; Ctrl+Z takes that back. */
  decide(ids: readonly string[], isKept: boolean): void {
    const { changes, ...rest } = this.#view.state.field(reviewField);
    const decided = changes.filter(({ id }) => ids.includes(id));
    const edits = isKept
      ? []
      : decided.map((change) => ({
          from: change.from,
          to: endOf(change),
          insert: change.oldText,
        }));
    const moved = this.#view.state.changes(edits);
    const left = changes
      .filter((change) => !decided.includes(change))
      .map((change) => ({ ...change, from: moved.mapPos(change.from, 1) }));
    this.#view.dispatch({
      changes: moved,
      effects: setReview.of({ ...rest, changes: left }),
      annotations: [isRuled.of(true), isolateHistory.of('full')],
      userEvent: 'input.review',
    });
  }

  /** Inserts code at the cursor, as if the user had typed it. */
  insertCode(code: string): void {
    const view = this.#view;
    const { main } = view.state.selection;
    const from =
      this.#mode === 'visual' ? textPosition(visualNodes(view.state), main.from) : main.from;
    const changes = [{ from, to: Math.max(from, main.to), insert: code }];
    view.dispatch(toTransaction({ changes, cursor: from + code.length }, 'input.complete'));
    view.focus();
  }

  /**
   * Adds a note on the selected words, or on the paragraph of the cursor.
   *
   * @returns False if there is no text for it.
   */
  addNote(author: string): boolean {
    const place = this.#mode === 'visual' ? pickedPlace(this.#view.state) : null;
    return writeNoteOn(this.#view, author, place ?? undefined);
  }

  /** Shows a note, which has this id. */
  showNote(id: string): boolean {
    return showNote(this.#view, (note) => note.id === id);
  }

  /** Removes a note. Ctrl+Z brings it back. */
  removeNote(id: string): boolean {
    return removeNoteOf(this.#view, id);
  }

  /** Selects a part of the text and scrolls to it. */
  select({ from, to }: Range): void {
    this.#view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
  }

  /** Selects a place and goes on there. Code that the visual view hides there is opened. */
  showPlace(range: Range): void {
    // Words in a note are on its card.
    const isInside = ({ from, to }: Range) => from <= range.from && range.from <= to;
    if (this.#mode === 'visual' && showNote(this.#view, isInside)) return;
    this.select(range);
    this.#view.focus();
    if (this.#mode === 'visual') revealCodeAt(this.#view, range.from);
  }

  /** Shows the code of the settings, which the visual view draws as a box. */
  showSettingsCode(): void {
    if (this.#mode === 'visual') revealCodeAt(this.#view, 0);
    else this.goToLine(1);
  }

  /** Shows images and program code again after files in the project folder changed. */
  refreshImages(changed: readonly string[]): void {
    this.#pictures.refresh(changed);
    this.#code.refresh(changed);
  }

  /** Shows another image in a figure. */
  #replaceImage(figure: number, part: number, image: File): void {
    this.#changeImages(figure, [image], (text, node, [saved]) => ({
      edit:
        node.parts.length > 0
          ? setPartImage(text, node, part, saved!)
          : setFigureImage(node, saved!.path, saved!.isTall),
      picked: null,
    }));
  }

  /** Shows another file in the program code at a position. The app adds it to the project first. */
  #replaceCode(listing: number, file: File): void {
    const range: Range = { from: listing, to: listing + 1 };
    this.#waiting.add(range);
    this.#events.onListingFile(file, (added) => {
      // Not there anymore after another document was opened.
      if (!this.#waiting.delete(range)) return false;
      const node = scanLatex(this.text).find(({ from }) => from === range.from);
      if (node?.kind !== 'listing') return false;
      this.#view.dispatch({
        ...toTransaction(setListingFile(this.text, node, added.path), 'input.figure'),
        annotations: [isRuled.of(true), isolateHistory.of('full')],
        scrollIntoView: false,
      });
      return true;
    });
  }

  /** Puts images beside another one of a figure. */
  #addImages(figure: number, part: number, side: 'left' | 'right', images: File[]): void {
    if (!this.#canBeBeside()) return;
    this.#changeImages(figure, images, (text, node, saved) => {
      const edit = addImages(text, scanLatex(text), node, part, side, saved);
      this.#explainPackage(text);
      // The new image is selected, so that its width and caption are one click away.
      return { edit, picked: side === 'left' ? part : part + 1 };
    });
  }

  /** Lets the user choose images, and puts them at the right side of another one. */
  #chooseBeside(figure: number, part: number): void {
    if (!this.#canBeBeside()) return;
    chooseImage((images) => this.#addImages(figure, part, 'right', images), undefined, true);
  }

  /** The same for the selected picture, or the figure with the cursor. */
  #insertBeside(): void {
    const { state } = this.#view;
    const picked = this.#mode === 'visual' ? pickedFigure(state) : null;
    const { head } = state.selection.main;
    const nodes = scanLatex(this.text);
    const node = nodes.find(
      ({ from, to }) => from <= (picked?.from ?? head) && (picked?.from ?? head) <= to,
    );
    if (node?.kind === 'figure') {
      const under = node.parts.findIndex(({ from, to }) => from <= head && head <= to);
      const last = Math.max(node.parts.length - 1, 0);
      this.#chooseBeside(node.from, picked?.part ?? (under < 0 ? last : under));
    } else if (node && /^\\begin\{figure/.test(this.text.slice(node.from, node.from + 20))) {
      this.#events.onMessage(
        'This figure has code that Reda does not change by itself. Add the image in the code view.',
      );
    } else {
      this.#events.onMessage(
        'Click the picture that gets another image beside it, then try again.',
      );
    }
  }

  /** Whether LaTeX accepts images side by side in this document. If not, it says why. */
  #canBeBeside(): boolean {
    const name = conflictingPackage(pasteSettingsOf(this.#view.state).packages);
    if (name) {
      this.#events.onMessage(
        `This document uses the package ${name}, which does not work together with subcaption. Reda needs subcaption for images side by side. Remove \\usepackage{${name}} first.`,
      );
    }
    return name === null;
  }

  /** Says what to add when the settings are in another file, which Reda does not change. */
  #explainPackage(text: string): void {
    const { state } = this.#view;
    const isIncluded = !/^[ \t]*\\documentclass\b/m.test(text);
    if (!isIncluded || pasteSettingsOf(state).packages.has('subcaption')) return;
    const main = mainFileOf(state) ?? 'the main file';
    this.#events.onMessage(
      `Images side by side need a package. Add \\usepackage{subcaption} in ${main}, on its own line below \\documentclass.`,
    );
  }

  /**
   * Hands images for the figure at a position to the app, which saves them first.
   *
   * @param change Calculates the edit, and the part of the figure to select, if any.
   */
  #changeImages(
    figure: number,
    images: File[],
    change: (
      text: string,
      node: FigureNode,
      saved: SavedImage[],
    ) => { edit: TextEdit | null; picked: number | null },
  ): void {
    const range: Range = { from: figure, to: figure + 1 };
    this.#waiting.add(range);
    this.#events.onFigureImages(images, (saved) => {
      // Not there anymore after another document was opened.
      if (!this.#waiting.delete(range)) return false;
      const node = scanLatex(this.text).find(({ from }) => from === range.from);
      if (node?.kind !== 'figure') return false;
      const { edit, picked } = change(this.text, node, saved);
      if (!edit) return false;
      const from = this.#view.state.changes(edit.changes).mapPos(range.from, -1);
      const isPicked = picked !== null && this.#mode === 'visual';
      this.#view.dispatch({
        ...toTransaction(edit, 'input.figure'),
        // One step of its own for Ctrl+Z.
        annotations: [isRuled.of(true), isolateHistory.of('full')],
        effects: isPicked ? pickPart(from, picked) : [],
        scrollIntoView: false,
      });
      if (isPicked) this.#view.focus();
      return true;
    });
  }

  /** Inserts a DOI as text and asks for its citation. Returns false inside other code. */
  #insertDoi(doi: string): boolean {
    const view = this.#view;
    const { text } = this;
    const nodes = scanLatex(text);
    const { from, to } = view.state.selection.main;
    const place = citationPlace(text, nodes, from);
    if (place === 'code') return false;
    const isText = this.#mode === 'visual' && place === 'text';
    const insert = isText ? escapeText(doi) : doi;
    const edit = isText
      ? replaceVisible(text, nodes, { from: textPosition(nodes, from), to }, insert)
      : { changes: [{ from, to, insert }], cursor: from + insert.length };
    view.dispatch(toTransaction(edit, 'input.paste'));

    const end = view.state.selection.main.head;
    const range: Range = { from: end - insert.length, to: end };
    this.#waiting.add(range);
    this.#events.onDoi(doi, (key, bibliography) => {
      // Not there anymore after another document was opened.
      const isKnown = this.#waiting.delete(range);
      const now = this.text;
      if (!isKnown || now.slice(range.from, range.to) !== insert) return false;
      const { head } = view.state.selection.main;
      const replaced = insertCitation(now, scanLatex(now), range, key, bibliography, head);
      view.dispatch({ ...toTransaction(replaced, 'input.complete'), scrollIntoView: false });
      return true;
    });
    return true;
  }

  /** Inserts copied cells as a table near the cursor. Returns false if that is not possible. */
  #insertTable(cells: string[][]): boolean {
    const { text } = this;
    const nodes = scanLatex(text);
    const { main } = this.#view.state.selection;
    // Inside code, such as another table or a listing, the user wants the text itself.
    const isInCode = nodes.some(
      ({ kind, from, to }) =>
        (kind === 'chip' || kind === 'figure' || kind === 'table' || kind === 'listing') &&
        from < main.head &&
        main.head < to,
    );
    if (isInCode) return false;
    const edit = insertTable(text, nodes, main, cells);
    // The code view shows what was copied, so nothing is replaced there.
    const isVisual = edit && this.#mode === 'visual';
    return this.#insertBlock(isVisual ? keepCharacters(text, edit, this.facts.fonts) : edit);
  }

  /**
   * Inserts copied text with its headings, lists and so on. Returns false if the text itself is
   * wanted: in the code view, which shows exactly what was copied, in opened code, and if there is
   * no formatting.
   */
  #insertFormatted(pasted: Pasted, plain: string): boolean {
    if (this.#mode !== 'visual' || !pasted.hasFormatting) return false;
    const view = this.#view;
    const { state } = view;
    const result = pasteFormatted(this.text, visualNodes(state), state.selection.main, pasted, {
      settings: pasteSettingsOf(state),
      fonts: this.facts.fonts,
      plain,
    });
    if (!result) return false;
    view.dispatch({
      ...toTransaction(result.edit, 'input.paste'),
      // One step of its own for Ctrl+Z, also when the user typed a moment ago.
      annotations: [isRuled.of(true), isolateHistory.of('full')],
    });
    view.focus();
    this.#events.onPasteReport(result.message);
    return true;
  }

  /** Inserts a plot of a data file near the cursor. Returns false if there is no place. */
  insertPlot(data: DataFile, options: PlotOptions): boolean {
    const { text } = this;
    const { main } = this.#view.state.selection;
    return this.#insertBlock(insertPlot(text, scanLatex(text), main, data, options));
  }

  /** Inserts the cells of a data file as a table that knows its file. */
  insertDataTable(cells: string[][], comment: string): boolean {
    const { text } = this;
    const { main } = this.#view.state.selection;
    return this.#insertBlock(insertTable(text, scanLatex(text), main, cells, comment));
  }

  /** Applies an edit that inserts a figure or table. Returns false if there is none. */
  #insertBlock(edit: TextEdit | null): boolean {
    if (!edit) return false;
    const view = this.#view;
    view.dispatch(toTransaction(edit, 'input.paste'));
    view.focus();
    return true;
  }

  /** Shows another document. A new state also clears the undo history of the old one. */
  load(text: string): void {
    this.#waiting.clear();
    this.#pictures.clear();
    this.#code.clear();
    this.#loading = true;
    this.#view.setState(this.#createState(text));
    this.#loading = false;
    this.#view.scrollDOM.scrollTop = 0;
    this.#events.onText(text);
  }

  /** Puts the cursor in the document if it has no text yet, so that typing works at once. */
  startTyping(): void {
    const { text } = this;
    const [start, end] = scanLatex(text).filter(({ kind }) => kind === 'frame');
    if (!start || !end || text.slice(start.to, end.from).trim() !== '') return;
    // On the empty line below \begin{document}.
    const anchor = Math.min(start.to + 1, end.from);
    this.#view.dispatch({ selection: { anchor }, scrollIntoView: true });
    this.#view.focus();
  }

  /**
   * Shows a newer version of the open document. Only the part that differs is replaced, so
   * the cursor and the scroll position stay, and Ctrl+Z brings the old version back.
   */
  update(text: string): void {
    const old = this.text;
    if (text === old) return;
    let start = 0;
    while (start < old.length && start < text.length && old[start] === text[start]) start++;
    let oldEnd = old.length;
    let newEnd = text.length;
    while (oldEnd > start && newEnd > start && old[oldEnd - 1] === text[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    this.#loading = true;
    this.#view.dispatch({
      changes: { from: start, to: oldEnd, insert: text.slice(start, newEnd) },
      // Always its own step for Ctrl+Z, also when the user typed a moment ago.
      annotations: isolateHistory.of('full'),
    });
    this.#loading = false;
  }

  /**
   * Puts the cursor on a line and scrolls it to the middle. Code that the visual view hides
   * there is opened.
   *
   * @param word The word that was clicked in the PDF; null if the click was not on a word.
   *   Leave it out when the code itself matters, for example for an error.
   */
  goToLine(line: number, word?: WordInPdf | null): void {
    const { doc } = this.#view.state;
    const target = doc.line(Math.min(Math.max(line, 1), doc.lines));
    const indent = /^\s*/.exec(target.text)?.[0].length ?? 0;
    const position = (word && findWord(this.text, line, word)) ?? target.from + indent;
    this.#view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: 'center' }),
    });
    this.#view.focus();
    if (this.#mode !== 'visual') return;
    if (showNote(this.#view, ({ from, to }) => from <= position && position <= to)) return;
    // A click on a picture in the PDF, not on the words of its caption.
    if (word === null && pickFigureAt(this.#view, position)) return;
    if (word === undefined || !openFormulaAt(this.#view, position)) {
      revealCodeAt(this.#view, position);
    }
  }

  /** Underlines the lines with problems and marks them in the margin. */
  showDiagnostics(diagnostics: readonly Diagnostic[]): void {
    const { doc } = this.#view.state;
    const marks = diagnostics.flatMap((diagnostic): EditorMark[] => {
      const { line } = diagnostic;
      if (line === null || line < 1 || line > doc.lines) return [];
      const { from, to, text } = doc.line(line);
      // When a fix names the exact text, mark only that. Otherwise mark the whole line,
      // which in LaTeX can be a complete paragraph.
      const { fix } = diagnostic;
      const column = fix?.line === line ? text.indexOf(fix.find) : -1;
      const indent = /^\s*/.exec(text)?.[0].length ?? 0;
      return [
        {
          from: from + (column >= 0 ? column : indent),
          to: fix && column >= 0 ? from + column + fix.find.length : to,
          severity: diagnostic.severity === 'badbox' ? 'info' : diagnostic.severity,
          message: [diagnostic.title, diagnostic.explanation]
            .filter((part) => part !== undefined)
            .map(plain)
            .join('\n'),
        },
      ];
    });
    this.#view.dispatch(setDiagnostics(this.#view.state, marks));
  }

  /**
   * Applies a one-click fix as a normal edit, so Ctrl+Z takes it back.
   *
   * @returns False when the text to replace is not there anymore.
   */
  applyFix(fix: QuickFix): boolean {
    const edit = locateFix(this.text, fix);
    if (!edit) return false;
    this.#view.dispatch({
      changes: edit.changes,
      ...(edit.cursor !== undefined && { selection: { anchor: edit.cursor } }),
      scrollIntoView: true,
      // One step of its own, also when the user typed a moment ago.
      annotations: isolateHistory.of('full'),
    });
    this.#view.focus();
    return true;
  }

  /** Lets the user go on typing at the cursor. */
  focus(): void {
    this.#view.focus();
  }

  /** Removes the editor from the page. */
  destroy(): void {
    this.#view.destroy();
  }

  #createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [this.#extensions, this.#modeSlot.of(extensionsOf[this.#mode])],
    });
  }

  /** Reports the formatting at the cursor, but only when it is different. */
  #reportContext(state: EditorState): void {
    const context =
      this.#mode === 'visual' ? contextAt(visualNodes(state), state.selection.main.head) : null;
    const key = JSON.stringify(context);
    if (key === this.#context) return;
    this.#context = key;
    this.#events.onContext(context);
  }
}
