/**
 * The text editor: CodeMirror 6 with LaTeX colours, set up for Reda.
 *
 * It only knows about text and marks. Saving and compiling are decided elsewhere.
 */

import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { lintGutter, setDiagnostics, type Diagnostic as EditorMark } from '@codemirror/lint';
import { EditorState, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup, EditorView } from 'codemirror';
import type { Diagnostic, QuickFix } from '@reda/core/browser';

/** What the editor reports to the app. */
export interface EditorEvents {
  /** The user changed the text. */
  onEdit: () => void;
  /** The user pressed Ctrl+S. */
  onSave: () => void;
}

/** Colours come from styles.css, so light and dark mode need no separate themes. */
const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', backgroundColor: 'var(--background)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Ubuntu Mono', Consolas, monospace",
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

/** Removes the `backticks` from a title, for places that cannot show code. */
const plain = (text: string) => text.replaceAll('`', '');

/** The editor inside one element of the page. */
export class LatexEditor {
  readonly #view: EditorView;
  readonly #extensions: Extension;
  /** True while text is loaded by the app, which is not an edit by the user. */
  #loading = false;

  constructor(parent: HTMLElement, events: EditorEvents) {
    this.#extensions = [
      keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            events.onSave();
            return true;
          },
        },
      ]),
      basicSetup,
      StreamLanguage.define(stex),
      syntaxHighlighting(colours),
      theme,
      lintGutter(),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': 'LaTeX code' }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !this.#loading) events.onEdit();
      }),
    ];
    this.#view = new EditorView({ parent, state: this.#createState('') });
  }

  /** The complete text. */
  get text(): string {
    return this.#view.state.doc.toString();
  }

  /** Shows another document. A new state also clears the undo history of the old one. */
  load(text: string): void {
    this.#loading = true;
    this.#view.setState(this.#createState(text));
    this.#loading = false;
    this.#view.scrollDOM.scrollTop = 0;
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
    });
    this.#loading = false;
  }

  /** Puts the cursor on a line and scrolls it to the middle. */
  goToLine(line: number): void {
    const { doc } = this.#view.state;
    const target = doc.line(Math.min(Math.max(line, 1), doc.lines));
    const indent = /^\s*/.exec(target.text)?.[0].length ?? 0;
    const position = target.from + indent;
    this.#view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: 'center' }),
    });
    this.#view.focus();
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
    const { doc } = this.#view.state;
    // Lines may have moved since the compile, so look at the nearest lines first.
    for (let distance = 0; distance < doc.lines; distance++) {
      for (const number of new Set([fix.line - distance, fix.line + distance])) {
        if (number < 1 || number > doc.lines) continue;
        const line = doc.line(number);
        const column = line.text.indexOf(fix.find);
        if (column === -1) continue;
        const from = line.from + column;
        this.#view.dispatch({
          changes: { from, to: from + fix.find.length, insert: fix.replace },
          selection: { anchor: from + fix.replace.length },
          scrollIntoView: true,
        });
        this.#view.focus();
        return true;
      }
    }
    return false;
  }

  /** Removes the editor from the page. */
  destroy(): void {
    this.#view.destroy();
  }

  #createState(doc: string): EditorState {
    return EditorState.create({ doc, extensions: this.#extensions });
  }
}
