/**
 * The right side of the history page: what is different now from what it was in a version, with
 * the words that were added and removed.
 */

import { Undo2 } from 'lucide-react';
import { useMemo } from 'react';
import { compareTexts, type DiffPart, type FileChange, type Passage } from '@reda/core/browser';
import type { PassagePlace } from '../../shared/api.ts';
import { Button } from './ui/button.tsx';

/** Drawing thousands of passages would be slow, and nobody reads them. */
const MAX_PASSAGES = 200;

const STATUS_TEXT: Record<FileChange['status'], string> = {
  changed: 'changed since then',
  added: 'new since then',
  deleted: 'deleted since then',
};

interface VersionChangesProps {
  changes: FileChange[];
  /** True while something is being saved or restored. */
  busy: boolean;
  onRestoreFile: (file: string) => void;
  onRestorePassage: (file: string, passage: PassagePlace) => void;
}

/** Lists every file that is different. */
export function VersionChanges({
  changes,
  busy,
  onRestoreFile,
  onRestorePassage,
}: VersionChangesProps) {
  if (changes.length === 0) {
    return <p className="text-muted-foreground">Nothing has changed since this version.</p>;
  }
  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">
        <ins className="diff-added">Added</ins> and <del className="diff-removed">removed</del>{' '}
        since this version.
      </p>
      {changes.map((change) => (
        <FileChanges
          key={change.file}
          change={change}
          busy={busy}
          onRestoreFile={onRestoreFile}
          onRestorePassage={onRestorePassage}
        />
      ))}
    </>
  );
}

/** One file with its passages. */
function FileChanges({
  change: { file, oldFile, status, texts },
  busy,
  onRestoreFile,
  onRestorePassage,
}: Omit<VersionChangesProps, 'changes'> & { change: FileChange }) {
  const passages = useMemo(
    () => (texts && status === 'changed' ? compareTexts(texts.before, texts.now) : []),
    [status, texts],
  );
  const isOnlyRenamed = oldFile !== undefined && texts !== null && texts.before === texts.now;
  return (
    <section aria-label={file} className="mb-5">
      <div className="flex items-center gap-2 border-b pb-1">
        <h3 className="truncate font-semibold">{file}</h3>
        <span className="shrink-0 text-xs text-muted-foreground">
          {oldFile && status === 'changed' ? `was ${oldFile} then` : STATUS_TEXT[status]}
        </span>
        {status !== 'added' && !isOnlyRenamed && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6"
            disabled={busy}
            onClick={() => onRestoreFile(file)}
          >
            <Undo2 /> {status === 'deleted' ? 'Bring this file back' : 'Restore this file'}
          </Button>
        )}
      </div>
      {status === 'changed' && passages.length === 0 && (
        <p className="mt-2 text-muted-foreground">
          {isOnlyRenamed
            ? 'Only its name is different.'
            : texts
              ? 'Only the way the file is stored is different.'
              : 'Its contents are different.'}
        </p>
      )}
      {passages.slice(0, MAX_PASSAGES).map((passage) => (
        <PassageChange
          key={passage.from}
          passage={passage}
          busy={busy}
          onRestore={() => onRestorePassage(file, passage)}
        />
      ))}
      {passages.length > MAX_PASSAGES && (
        <p className="mt-2 text-muted-foreground">
          And {passages.length - MAX_PASSAGES} more places. Restore the file to bring all of them
          back.
        </p>
      )}
    </section>
  );
}

/** Text with its added and removed words marked. */
export function ChangedWords({ parts }: { parts: DiffPart[] }) {
  return parts.map(({ kind, text }, index) =>
    kind === 'same' ? (
      text
    ) : kind === 'added' ? (
      <ins key={index} className="diff-added">
        {text}
      </ins>
    ) : (
      <del key={index} className="diff-removed">
        {text}
      </del>
    ),
  );
}

/** One changed place in a file. */
function PassageChange({
  passage: { line, oldText, newText, parts },
  busy,
  onRestore,
}: {
  passage: Passage;
  busy: boolean;
  onRestore: () => void;
}) {
  return (
    <div className="mt-2 border">
      <div className="flex items-center bg-muted px-2 text-xs text-muted-foreground">
        Line {line}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-6"
          disabled={busy}
          onClick={onRestore}
        >
          {oldText === '' ? 'Remove again' : newText === '' ? 'Bring back' : 'Restore'}
        </Button>
      </div>
      <p className="px-2 py-1.5 leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <ChangedWords parts={parts} />
      </p>
    </div>
  );
}
