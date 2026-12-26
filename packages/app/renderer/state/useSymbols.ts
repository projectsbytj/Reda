/**
 * What the interface knows and does about the list of symbols. The list itself is a table in the
 * document, so every change here is an edit of the text, which Ctrl+Z takes back.
 */

import { useCallback, useMemo } from 'react';
import {
  changeSymbolList,
  createSymbolList,
  describeSymbols,
  findMacros,
  readFonts,
  readPasteSettings,
  type DocumentFonts,
  type Macro,
  type Range,
  type SymbolChange,
  type SymbolOverview,
} from '@reda/core/browser';
import type { Workspace } from './useWorkspace.ts';

/** What the panel needs to draw a symbol and to write the cells. */
export interface SymbolDrawing {
  macros: Record<string, Macro>;
  fonts: DocumentFonts;
  /** True if the document can use the units of siunitx. */
  hasUnits: boolean;
}

/** Creates the actions. They use the open file and the editor of the workspace. */
export function useSymbols(workspace: Workspace) {
  const { allSources, documentText, otherTexts, openFile, rootFile, showsSymbols, withEditor } =
    workspace;
  const { dismissNotice, showError } = workspace;
  const main = rootFile ?? openFile;

  const known = useMemo((): { overview: SymbolOverview; drawing: SymbolDrawing } | null => {
    // The sources are read from the editor. These say when they are different.
    void [documentText, otherTexts, openFile];
    if (!showsSymbols || main === null) return null;
    const sources = allSources();
    const texts = sources.map(({ text }) => text);
    return {
      overview: describeSymbols(sources, main),
      drawing: {
        macros: Object.assign({}, ...texts.map(findMacros)) as Record<string, Macro>,
        fonts: readFonts(sources.find(({ file }) => file === main)?.text ?? ''),
        hasUnits: readPasteSettings(texts).packages.has('siunitx'),
      },
    };
  }, [allSources, documentText, main, openFile, otherTexts, showsSymbols]);
  const overview = known?.overview ?? null;

  /** Changes the list. Its file is opened, so that Ctrl+Z can take the change back. */
  const change = useCallback(
    (what: SymbolChange) => {
      if (!overview?.list) return;
      const { macros } = overview;
      void withEditor(overview.list.file, (editor) => {
        // The text can be newer than the panel.
        const edit = changeSymbolList(editor.text, what, macros);
        if (edit && edit.changes.length > 0) editor.apply(edit);
      });
    },
    [overview, withEditor],
  );

  /** Writes a new list into the document, and shows it. */
  const create = useCallback(() => {
    if (main === null) return;
    const file = createSymbolList(allSources(), main)?.file;
    if (file === undefined) {
      showError('This document has no text yet, so there is no place for the list.');
      return;
    }
    dismissNotice();
    void withEditor(file, (editor) => {
      const created = createSymbolList(allSources(), main);
      if (created?.file !== file) return;
      editor.apply(created.edit);
      const at = editor.text.indexOf('% Symbol list of Reda.');
      editor.select({ from: at, to: at });
    });
  }, [allSources, dismissNotice, main, showError, withEditor]);

  /** Goes to a place in the text. */
  const show = useCallback(
    ({ file, from, to }: Range & { file: string }) => {
      const text = allSources().find((source) => source.file === file)?.text ?? '';
      // The editor has no Windows line ends, but a file that is not open can have them.
      const positionOf = (at: number) => text.slice(0, at).replaceAll('\r\n', '\n').length;
      const range = { from: positionOf(from), to: positionOf(to) };
      void withEditor(file, (editor) => {
        editor.showPlace(range);
      });
    },
    [allSources, withEditor],
  );

  return { overview, drawing: known?.drawing ?? null, change, create, show };
}
