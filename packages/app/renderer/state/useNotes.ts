/**
 * What the interface knows and does about notes: the list of all notes of the document, adding
 * and removing one, and the PDF that shows them to a reader.
 */

import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_NOTE_AUTHOR, findNotes, placeOfNote, type PlacedNote } from '@reda/core/browser';
import type { Workspace } from './useWorkspace.ts';

/** A note in the list. */
export interface ListedNote {
  file: string;
  /** Line of its words, counted from 1. */
  line: number;
  note: PlacedNote;
}

/** Creates the actions. They use the open file, the editor and the compiler of the workspace. */
export function useNotes(workspace: Workspace) {
  const { allSources, documentText, otherTexts, openFile, withEditor, noteName } = workspace;
  const [showsNotes, setShowsNotes] = useState(false);

  const notes = useMemo(() => {
    // The sources are read from the editor. These say when they are different.
    void [documentText, otherTexts, openFile];
    return allSources().flatMap(({ file, text }) =>
      findNotes(text).map((note): ListedNote => {
        const line = text.slice(0, placeOfNote(note).from).split('\n').length;
        return { file, line, note };
      }),
    );
  }, [allSources, documentText, otherTexts, openFile]);

  /** Goes to a note, also in another file. */
  const showNote = useCallback(
    ({ file, note }: ListedNote) =>
      void withEditor(file, (editor) => {
        editor.showNote(note.id);
      }),
    [withEditor],
  );

  /** Removes a note that is done. Its file is opened, so that Ctrl+Z can bring it back. */
  const finishNote = useCallback(
    ({ file, note }: ListedNote) =>
      void withEditor(file, (editor) => {
        editor.removeNote(note.id);
      }),
    [withEditor],
  );

  return {
    notes,
    showsNotes,
    openNotes: useCallback(() => setShowsNotes(true), []),
    closeNotes: useCallback(() => setShowsNotes(false), []),
    toggleNotes: useCallback(() => setShowsNotes((shown) => !shown), []),
    showNote,
    finishNote,
    /** Empty in the field while the notes have the usual name. */
    name: noteName === DEFAULT_NOTE_AUTHOR ? '' : noteName,
  };
}
