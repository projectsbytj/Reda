/**
 * The lists that appear while typing: what can be inserted after "/" on an empty line, and
 * labels and sources in \ref{...} and \cite{...}.
 */

import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { EditorState, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
  addLabel,
  citationPlace,
  newLabel,
  referenceTargets,
  scanLatex,
  searchSources,
  searchTargets,
  targetLabel,
  targetTitle,
  type PlacedTarget,
  type TextEdit,
} from '@reda/core/browser';
import { factsOf } from './documentFacts.ts';
import { searchCommands, type InsertKind } from './insertCommands.ts';

const MAX_SHOWN = 100;
const REF = /\\(?:eq|auto|page|name|c|C|v)?ref\*?\{([^{}]*)$/;
const CITE = /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^{}]*)$/;

interface CompletionHost {
  /** False for files that are not documents. */
  isDocument: () => boolean;
  /** Inserts something at the cursor, after the typed "/" was removed. */
  insert: (kind: InsertKind) => void;
  /** Applies an edit that already follows the rules of the visual view. */
  apply: (view: EditorView, edit: TextEdit) => void;
}

/** Creates the lists. */
export function completions(host: CompletionHost): Extension {
  const commands = (context: CompletionContext): CompletionResult | null => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const typed = /^\s*\/([\p{L} ]*)$/u.exec(state.sliceDoc(line.from, pos));
    if (!typed || pos !== line.to || !host.isDocument()) return null;
    const text = state.doc.toString();
    if (citationPlace(text, scanLatex(text), pos) !== 'text') return null;
    const from = pos - typed[1]!.length - 1;
    const options = searchCommands(typed[1]!).map(({ kind, label, hint }): Completion => ({
      label,
      detail: hint,
      apply: (view) => {
        const { head } = view.state.selection.main;
        host.apply(view, { changes: [{ from, to: head, insert: '' }], cursor: from });
        host.insert(kind);
      },
    }));
    return options.length > 0 ? { from, options, filter: false } : null;
  };

  const labels = (context: CompletionContext): CompletionResult | null => {
    const place = argumentAt(context, REF);
    if (!place || !host.isDocument()) return null;
    const facts = factsOf(context.state);
    const targets = referenceTargets(facts.targets, facts.openFile);
    const isUsed = (label: string) => facts.byLabel.has(label) || label in facts.labels;
    const optionOf = (target: PlacedTarget): Completion => {
      const label = target.labels[0] ?? newLabel(target, isUsed);
      return {
        label,
        displayLabel: `${targetLabel(target)}: ${targetTitle(target)}`,
        detail: label,
        apply: (view) => {
          const edit = fillArgument(view, place.from, label);
          const added = addLabel(target, label);
          if (added) {
            edit.changes.push(added);
            if (added.from <= place.from) edit.cursor += added.insert.length;
            edit.changes.sort((a, b) => a.from - b.from);
          }
          host.apply(view, edit);
        },
      };
    };
    const options = searchTargets(targets, place.query).slice(0, MAX_SHOWN).map(optionOf);
    return { from: place.from, options, filter: false };
  };

  const sources = (context: CompletionContext): CompletionResult | null => {
    const place = argumentAt(context, CITE);
    if (!place) return null;
    const { bibliography } = factsOf(context.state);
    const options = searchSources(bibliography, place.query)
      .slice(0, MAX_SHOWN)
      .map(({ key, author, title, year }): Completion => ({
        label: key,
        displayLabel: [author, year, title].filter(Boolean).join(', ') || key,
        detail: key,
        apply: (view) => host.apply(view, fillArgument(view, place.from, key)),
      }));
    return { from: place.from, options, filter: false };
  };

  return [
    autocompletion({ icons: false }),
    EditorState.languageData.of(() =>
      [commands, labels, sources].map((source) => ({ autocomplete: source })),
    ),
  ];
}

/** Finds the label or key that is being typed, which is after the last comma. */
function argumentAt({ state, pos }: CompletionContext, pattern: RegExp) {
  const line = state.doc.lineAt(pos);
  const typed = pattern.exec(state.sliceDoc(line.from, pos))?.[1];
  if (typed === undefined) return null;
  const query = typed.slice(typed.lastIndexOf(',') + 1).trimStart();
  return { from: pos - query.length, query };
}

/** Writes a label or key, and moves the cursor behind the bracket. */
function fillArgument(view: EditorView, from: number, value: string) {
  const { state } = view;
  const { head } = state.selection.main;
  const next = state.sliceDoc(head, head + 1);
  const isClosed = next === '}' || next === ',';
  const insert = isClosed ? value : `${value}}`;
  return {
    changes: [{ from, to: head, insert }],
    cursor: from + insert.length + (next === '}' ? 1 : 0),
  };
}
