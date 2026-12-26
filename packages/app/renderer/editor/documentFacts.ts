/**
 * What the editor knows about the complete document: its numbers, labels and sources.
 *
 * The facts come from the last compile. The text in the editor is newer, so its headings,
 * figures and equations are found again after every change.
 */

import { StateEffect, StateField, type EditorState, type Text } from '@codemirror/state';
import {
  readUnitSettings,
  VALUES_FILE,
  readFonts,
  knowDocument,
  numberDocument,
  readPasteSettings,
  readValues,
  readVersions,
  type BibliographyEntry,
  type DocumentFonts,
  type KnownDocument,
  type LatexNode,
  type PasteSettings,
  type PlacedTarget,
  type ReportValue,
  type UnitSettings,
  type Versions,
} from '@reda/core/browser';

interface Knowledge {
  /** Null until the files of the document have been read. */
  document: KnownDocument | null;
  openFile: string;
}

export interface DocumentFacts {
  /** False while only the open file is known, so that a missing label says nothing. */
  isComplete: boolean;
  openFile: string;
  targets: PlacedTarget[];
  byLabel: ReadonlyMap<string, PlacedTarget>;
  /** Numbers by LaTeX, also of labels that Reda does not find itself. */
  labels: Readonly<Record<string, string>>;
  /** What the PDF shows for each source. */
  citations: Readonly<Record<string, string>>;
  bibliography: readonly BibliographyEntry[];
  /** The numbers that the text uses by name. */
  values: readonly ReportValue[];
  /** How the document prints numbers with units. */
  units: UnitSettings;
  /** The versions of the document; null if it has none. */
  versions: Versions | null;
  /** Which characters the document can print. */
  fonts: DocumentFonts;
  /** Whether the document can use \eqref. */
  hasEqref: boolean;
  /** Whether the parts of figures have the usual letters, as in "(a)". */
  hasUsualLetters: boolean;
}

/** Gives the editor new knowledge. */
export const setKnowledge = StateEffect.define<Knowledge>();

/** Holds the knowledge. Every editor state needs this field. */
export const knowledgeField = StateField.define<Knowledge>({
  create: () => ({ document: null, openFile: '' }),
  update: (value, { effects }) => effects.find((effect) => effect.is(setKnowledge))?.value ?? value,
});

const cache = new WeakMap<Text, { knowledge: Knowledge; facts: DocumentFacts }>();

/**
 * Returns the facts for the text of now.
 *
 * @param nodes The parts of the text, if they are known already.
 */
export function factsOf(state: EditorState, nodes?: readonly LatexNode[]): DocumentFacts {
  const knowledge = state.field(knowledgeField);
  const known = cache.get(state.doc);
  if (known?.knowledge === knowledge) return known.facts;

  const text = state.doc.toString();
  const { openFile } = knowledge;
  const document =
    knowledge.document ??
    knowDocument({
      rootFile: openFile,
      sources: [{ file: openFile, text }],
      labels: {},
      citations: {},
      bibliography: [],
    });
  const targets = numberDocument(document, openFile, text, nodes);
  const byLabel = new Map<string, PlacedTarget>();
  for (const target of targets) for (const label of target.labels) byLabel.set(label, target);
  const { labels, citations, bibliography, sources, rootFile } = document.info;
  const isRoot = openFile === rootFile;
  const rootText = isRoot ? text : sources.find(({ file }) => file === rootFile)?.text;
  const codes = [text, ...sources.filter(({ file }) => file !== openFile).map((file) => file.text)];
  const facts: DocumentFacts = {
    isComplete: knowledge.document !== null,
    openFile,
    targets,
    byLabel,
    labels,
    citations,
    bibliography,
    values: sources
      .filter(({ file }) => file.split('/').at(-1) === VALUES_FILE)
      .flatMap((source) => readValues(source.text)),
    units: readUnitSettings(
      [
        { file: openFile, text },
        ...sources.filter(({ file }) => file !== openFile),
        ...(document.info.styles ?? []),
      ],
      rootFile,
    ),
    versions: readVersions(rootText ?? ''),
    fonts: readFonts(rootText ?? ''),
    hasEqref: codes.some((code) => /\{[^{}]*\b(?:amsmath|mathtools)\b[^{}]*\}/.test(code)),
    hasUsualLetters: !codes.some((code) =>
      /\\(?:the|p@)subfigure|labelformat|\{subcaption\}\[|\[[^\]\n]*label[^\]\n]*\]\{subcaption\}/.test(
        code,
      ),
    ),
  };
  cache.set(state.doc, { knowledge, facts });
  return facts;
}

/** The main file of the document; null until its files have been read. */
export const mainFileOf = (state: EditorState): string | null =>
  state.field(knowledgeField).document?.info.rootFile ?? null;

/**
 * Reads the packages and the class of the complete document, for pasted text. It looks through
 * all files, so it is not part of the facts, which are needed after every key.
 */
export function pasteSettingsOf(state: EditorState): PasteSettings {
  const { document, openFile } = state.field(knowledgeField);
  const others = document?.info.sources.filter(({ file }) => file !== openFile) ?? [];
  return readPasteSettings([state.doc.toString(), ...others.map(({ text }) => text)]);
}
