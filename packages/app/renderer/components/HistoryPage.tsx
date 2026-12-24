/**
 * The version history: the tree of saved versions on the left, and what has changed since the
 * selected one on the right. It covers the panels, so nothing can be typed while versions are compared.
 */

import { cn } from 'cn';
import { Undo2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { ProjectChange } from '../../shared/api.ts';
import { useHistory } from '../state/useHistory.ts';
import { BranchBar } from './BranchBar.tsx';
import { MergePanel } from './MergePanel.tsx';
import { Button } from './ui/button.tsx';
import { VersionChanges } from './VersionChanges.tsx';
import { dayOf, timeOf, VersionTree } from './VersionTree.tsx';

interface HistoryPageProps {
  onRestored: (change: ProjectChange) => Promise<void>;
  onClose: () => void;
  onError: (error: unknown) => void;
}

const TILE = 'min-h-0 border-2 bg-background focus-within:border-primary';

/** Draws the page. */
export function HistoryPage({ onRestored, onClose, onError }: HistoryPageProps) {
  const history = useHistory({ onRestored, onError });
  const { list, selected, changes, busy, merge } = history;
  const [name, setName] = useState('');

  // A button that was clicked can disappear, for example after going to another branch. Then
  // nothing on the page has the focus, and Escape would not reach it.
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && event.target === document.body) onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void history.save(name).then((saved) => {
      if (saved) setName('');
    });
  };

  return (
    <div
      role="region"
      aria-label="Version history"
      // Receives the focus after a click on normal text, so that Escape keeps working.
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      className="absolute inset-x-2 inset-y-0 z-10 grid grid-cols-[minmax(17rem,28rem)_1fr] gap-1 bg-desk outline-none"
    >
      <div className={cn('flex flex-col', TILE)}>
        <form onSubmit={save} className="flex gap-1.5 border-b p-2">
          <input
            autoFocus
            value={name}
            onChange={({ target }) => setName(target.value)}
            maxLength={100}
            aria-label="Name of the version"
            placeholder="Such as Sent to professor"
            className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" size="sm" disabled={busy || name.trim() === ''}>
            Save a version
          </Button>
        </form>
        <nav aria-label="Versions" className="min-h-0 flex-1 overflow-y-auto p-2">
          {list?.problem && <p className="mb-2 px-2 text-warning">{list.problem}</p>}
          {list?.versions.length === 0 && (
            <p className="px-2 text-muted-foreground">
              There are no versions yet. Reda saves one about every ten minutes while you work.
            </p>
          )}
          {list && (
            <VersionTree list={list} selected={selected?.id ?? null} onSelect={history.select} />
          )}
          {list?.hasOlder && (
            <Button
              variant="outline"
              size="sm"
              className="mt-2 w-full"
              disabled={busy}
              onClick={() => void history.loadOlder(list.versions.length)}
            >
              Show older versions
            </Button>
          )}
        </nav>
        <p className="border-t p-2 text-xs text-muted-foreground">
          The versions are only on this computer, so they are not a backup.
        </p>
      </div>

      <div className={cn('flex flex-col', TILE)}>
        <div className="flex min-h-11 items-center gap-2 border-b px-3">
          <h2 className="truncate font-semibold">
            {merge
              ? `Merge ${merge.from.name} into ${merge.into.name}`
              : selected
                ? `${selected.name}, ${dayOf(selected.time)} ${timeOf(selected.time)}`
                : 'Version history'}
          </h2>
          {selected && !merge && (
            <Button
              size="sm"
              className="ml-auto"
              title="Brings all files of this version back, and you go on from there. The current text is saved first."
              // Files that are new stay when a version comes back, so they do not count.
              disabled={busy || !changes?.some(({ status }) => status !== 'added')}
              onClick={() => void history.restoreVersion(selected.id)}
            >
              <Undo2 /> Restore this version
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="not-[button+&]:ml-auto"
            title="Close (Escape)"
            aria-label="Close the history"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        {merge ? (
          <MergePanel
            // Another plan has other questions, so its answers start empty.
            key={`${merge.from.newest} ${merge.into.newest}`}
            plan={merge}
            busy={busy}
            onMerge={(choices) => void history.finishMerge(merge, choices)}
            onCancel={history.cancelMerge}
          />
        ) : (
          <>
            {list && selected && (
              <BranchBar key={selected.id} list={list} version={selected} history={history} />
            )}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <p role="status" className={history.message ? 'mb-3 font-medium' : ''}>
                {history.message}
              </p>
              {selected && !changes && <p className="text-muted-foreground">Comparing...</p>}
              {selected && changes && (
                <VersionChanges
                  changes={changes}
                  busy={busy}
                  onRestoreFile={(file) => void history.restoreFile(selected.id, file)}
                  onRestorePassage={(file, passage) => void history.restorePassage(file, passage)}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
