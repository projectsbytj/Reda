/**
 * The panel "Notes": all notes of the document with their words and answers, and the name that new
 * ones get.
 */

import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_NOTE_AUTHOR } from '@reda/core/browser';
import type { ListedNote } from '../state/useNotes.ts';
import { Button } from './ui/button.tsx';

interface NotesPanelProps {
  notes: readonly ListedNote[];
  /** The user's name on new notes; empty for the usual one. */
  name: string;
  onName: (name: string) => void;
  onShow: (note: ListedNote) => void;
  onDone: (note: ListedNote) => void;
  onClose: () => void;
}

/** Shows the panel above the editor. */
export function NotesPanel({ notes, name, onName, onShow, onDone, onClose }: NotesPanelProps) {
  const [typedName, setTypedName] = useState(name);
  const files = new Set(notes.map(({ file }) => file)).size;
  return (
    <section
      aria-label="Notes"
      className="flex max-h-[55%] shrink-0 flex-col border-b bg-muted/40 px-3 py-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Notes</h2>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          Your name
          <input
            value={typedName}
            placeholder={DEFAULT_NOTE_AUTHOR}
            maxLength={60}
            onChange={({ target }) => setTypedName(target.value)}
            onBlur={() => onName(typedName)}
            onKeyDown={({ key }) => {
              if (key === 'Enter') onName(typedName);
            }}
            className="h-6 w-32 border border-input bg-background px-1.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <Button
          variant="ghost"
          size="icon"
          className="h-6"
          title="Close (Escape)"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {notes.length === 0 ? (
        <p className="text-muted-foreground">
          There are no notes. Select words in the text and choose Note above the editor. Notes are
          never in the PDF.
        </p>
      ) : (
        <ul className="min-h-0 overflow-y-auto">
          {notes.map((entry) => {
            const { note, file, line } = entry;
            const isChanged = note.quote !== null && note.words === null;
            return (
              <li key={`${file} ${note.id}`} className="flex items-start gap-1 border-t py-1">
                <button
                  type="button"
                  onClick={() => onShow(entry)}
                  className="min-w-0 flex-1 px-1 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                >
                  <span className="block truncate text-xs text-muted-foreground">
                    {files > 1 ? `${file}, ` : ''}
                    line {line}, {note.author}
                    {note.quote !== null && `: “${note.quote}”`}
                    {isChanged && ' (the text has changed)'}
                  </span>
                  <span className="line-clamp-3 break-words whitespace-pre-line">
                    {note.text || 'Empty note'}
                  </span>
                  {note.answers.map(({ author, text }, answer) => (
                    <span
                      key={answer}
                      className="ml-3 line-clamp-2 break-words whitespace-pre-line text-muted-foreground"
                    >
                      {author}: {text}
                    </span>
                  ))}
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Remove this note. Ctrl+Z in the text brings it back."
                  onClick={() => onDone(entry)}
                >
                  <Check /> Done
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
