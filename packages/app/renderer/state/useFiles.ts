/**
 * What the interface knows and does about the files of a project: new chapters, renaming,
 * copying and deleting files, and finding a text in all of them.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  findText,
  type ChapterPlace,
  type ChapterPlan,
  type FileUses,
  type FoundPlace,
  type FoundText,
  type TextSearch,
} from '@reda/core/browser';
import type { Workspace } from './useWorkspace.ts';

/** The window that is open for a file. */
export type FileDialog =
  | { kind: 'chapter'; file: string; plan: ChapterPlan }
  | { kind: 'rename' | 'delete'; file: string; uses: FileUses };

/** What was found, and what for. */
export interface SearchResult {
  search: TextSearch;
  found: FoundText;
}

/** The search runs again this long after something has changed. */
const SEARCH_DELAY_MS = 150;
const NO_SEARCH: TextSearch = { text: '', matchCase: false, wholeWord: false };

/** Creates the actions. They use the open file, the editor and the compiler of the workspace. */
export function useFiles(workspace: Workspace) {
  const {
    save,
    open,
    changeFiles,
    followRename,
    leaveFiles,
    openAt,
    readEditor,
    showError,
    showLasting,
    focusEditor,
    documentText,
    openFile,
  } = workspace;
  const [dialog, setDialog] = useState<FileDialog | null>(null);
  const [showsSearch, setShowsSearch] = useState(false);
  const [search, setSearch] = useState<TextSearch>(NO_SEARCH);
  const [result, setResult] = useState<SearchResult | null>(null);
  /** Goes up when files have changed, so that the search runs again. */
  const [changes, setChanges] = useState(0);
  /** Goes up when the user asks for the search field again. */
  const [focusCount, setFocusCount] = useState(0);
  /** Counts the searches, so that a slow answer cannot replace a newer one. */
  const requestRef = useRef(0);

  /** Reads what a window shows. The files on the disk decide, so the open one is saved first. */
  const loadDialog = useCallback(
    async (kind: FileDialog['kind'], file: string): Promise<FileDialog> => {
      await save();
      return kind === 'chapter'
        ? { kind, file, plan: await window.reda.planChapter(file) }
        : { kind, file, uses: await window.reda.fileUses(file) };
    },
    [save],
  );

  /** Opens a window, or shows why that is not possible. */
  const showDialog = useCallback(
    (kind: FileDialog['kind'], file: string) => {
      loadDialog(kind, file).then(setDialog, showError);
    },
    [loadDialog, showError],
  );
  const closeDialog = useCallback(() => setDialog(null), []);

  /**
   * Runs the action of a window. If it fails, the window reads the files again, because they can
   * have changed since it was opened.
   */
  const run = useCallback(
    async (shown: FileDialog, action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (error) {
        await loadDialog(shown.kind, shown.file).then(setDialog, () => {});
        throw error;
      }
    },
    [loadDialog],
  );

  /** Creates a chapter and opens it with the cursor below its heading. */
  const addChapter = useCallback(
    (shown: FileDialog, title: string, place: ChapterPlace) =>
      run(shown, async () => {
        await changeFiles(
          () => window.reda.addChapter(shown.file, title, place),
          ({ file }) => openAt(file, ({ length }) => ({ from: length, to: length })),
        );
      }),
    [changeFiles, openAt, run],
  );

  /** Renames a file. An open file stays open. */
  const rename = useCallback(
    (shown: FileDialog & { uses: FileUses }, name: string) =>
      run(shown, () =>
        changeFiles(
          () => window.reda.renameFile(shown.file, name, shown.uses.uses),
          ({ file }) => followRename(shown.file, file),
        ),
      ),
    [changeFiles, followRename, run],
  );

  /** Moves a file to the recycle bin. If it was open, the main document opens. */
  const remove = useCallback(
    (shown: FileDialog & { uses: FileUses }, removesLines: boolean) =>
      run(shown, async () => {
        await changeFiles(
          () => window.reda.deleteFile(shown.file, shown.uses.uses, removesLines),
          () => leaveFiles([shown.file]),
        );
        showLasting(`${shown.file} is in the recycle bin. The version history has it too.`);
      }),
    [changeFiles, leaveFiles, run, showLasting],
  );

  /** Copies a file and opens the copy. */
  const duplicate = useCallback(
    async (file: string) => {
      try {
        await changeFiles(
          () => window.reda.duplicateFile(file),
          async (copy) => void (await open(copy.file)),
        );
      } catch (error) {
        showError(error);
      }
    },
    [changeFiles, open, showError],
  );

  const showInFolder = useCallback(
    (file: string) => void window.reda.showFile(file).catch(showError),
    [showError],
  );

  /** Opens the search, or goes back to its field. Selected words are searched at once. */
  const openSearch = useCallback(() => {
    const selected = readEditor()?.selected ?? '';
    if (selected.trim() !== '' && !selected.includes('\n')) {
      setSearch((current) => ({ ...current, text: selected }));
    }
    setShowsSearch(true);
    setFocusCount((count) => count + 1);
  }, [readEditor]);
  const closeSearch = useCallback(() => {
    setShowsSearch(false);
    focusEditor();
  }, [focusEditor]);

  useEffect(() => {
    if (!showsSearch) return;
    return window.reda.onProjectChange(() => setChanges((count) => count + 1));
  }, [showsSearch]);

  // Searches again after every change of the text, so the list always fits.
  useEffect(() => {
    const request = ++requestRef.current;
    if (!showsSearch) return;
    const timer = setTimeout(() => {
      const shown = readEditor();
      window.reda
        .searchFiles(search, shown && { file: shown.file, text: shown.text })
        .then((found) => {
          if (request === requestRef.current) setResult({ search, found });
        }, showError);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [changes, documentText, openFile, readEditor, search, showError, showsSearch]);

  /** Shows a found place in the editor. */
  const showPlace = useCallback(
    (file: string, place: FoundPlace, from: TextSearch) =>
      void openAt(file, (text) => {
        // The text can have changed a moment ago, so take the place that is nearest now.
        const distance = (range: { from: number }) => Math.abs(range.from - place.from);
        const [nearest] = findText(text, from).sort((a, b) => distance(a) - distance(b));
        return nearest ?? null;
      }),
    [openAt],
  );

  /** Replaces all places of a result. */
  const replaceAll = useCallback(
    async ({ search: searched, found }: SearchResult, replacement: string) => {
      try {
        const seen = found.files.map(({ file, count }) => ({ file, count }));
        await changeFiles(() => window.reda.replaceInFiles(searched, replacement, seen));
        const places = found.count === 1 ? '1 place' : `${found.count} places`;
        const files = seen.length === 1 ? '1 file' : `${seen.length} files`;
        showLasting(
          `Replaced ${places} in ${files}. To go back, restore the version "Before replacing" in the history.`,
        );
      } catch (error) {
        showError(error);
      } finally {
        setChanges((count) => count + 1);
      }
    },
    [changeFiles, showError, showLasting],
  );

  return {
    dialog,
    showDialog,
    closeDialog,
    addChapter,
    rename,
    remove,
    duplicate,
    showInFolder,
    showsSearch,
    openSearch,
    closeSearch,
    focusCount,
    search,
    setSearch,
    /** Null until there is a result for what is typed now. */
    result: result?.search === search ? result : null,
    showPlace,
    replaceAll,
  };
}

/** The files as the components see them. */
export type Files = ReturnType<typeof useFiles>;
