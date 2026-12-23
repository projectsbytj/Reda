/**
 * The version history: the saved versions on the left, and what has changed since the selected
 * one on the right. It covers the panels, so nothing can be typed while versions are compared.
 */

import { cn } from 'cn';
import { Bookmark, Undo2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Version } from '@reda/core/browser';
import type { ProjectChange } from '../../shared/api.ts';
import { useHistory } from '../state/useHistory.ts';
import { Button } from './ui/button.tsx';
import { VersionChanges } from './VersionChanges.tsx';

interface HistoryPageProps {
  onRestored: (change: ProjectChange) => Promise<void>;
  onClose: () => void;
  onError: (error: unknown) => void;
}

const TILE = 'min-h-0 border-2 bg-background focus-within:border-primary';

/** The day of a moment in words, for the headings of the list. */
function dayOf(time: number): string {
  const day = new Date(time);
  const daysAgo = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toDateString() === day.toDateString();
  };
  if (daysAgo(0)) return 'Today';
  if (daysAgo(1)) return 'Yesterday';
  return day.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The time of day, written as on the rest of the computer. */
const timeOf = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Puts versions that follow each other on the same day together. */
function byDay(versions: Version[]): { day: string; versions: Version[] }[] {
  const days: { day: string; versions: Version[] }[] = [];
  for (const version of versions) {
    const day = dayOf(version.time);
    const last = days.at(-1);
    if (last?.day === day) last.versions.push(version);
    else days.push({ day, versions: [version] });
  }
  return days;
}

/** Draws the page. */
export function HistoryPage({ onRestored, onClose, onError }: HistoryPageProps) {
  const history = useHistory({ onRestored, onError });
  const { list, selected, changes, busy } = history;
  const [name, setName] = useState('');
  const oldest = list?.versions.at(-1);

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
      className="absolute inset-x-2 inset-y-0 z-10 grid grid-cols-[minmax(15rem,22rem)_1fr] gap-1 bg-desk outline-none"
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
          {byDay(list?.versions ?? []).map(({ day, versions }) => (
            <section key={versions[0]!.id} aria-label={day}>
              <h3 className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{day}</h3>
              <ul>
                {versions.map((version) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      aria-current={version.id === selected?.id}
                      title={version.name}
                      onClick={() => history.select(version)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                        version.id === selected?.id && 'bg-accent',
                      )}
                    >
                      <span className="shrink-0 text-muted-foreground">{timeOf(version.time)}</span>
                      <span className={cn('truncate', version.kind === 'named' && 'font-semibold')}>
                        {version.name}
                      </span>
                      {version.kind === 'named' && (
                        <Bookmark className="ml-auto size-3.5 shrink-0 text-primary" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {list?.hasOlder && oldest && (
            <Button
              variant="outline"
              size="sm"
              className="mt-2 w-full"
              disabled={busy}
              onClick={() => void history.loadOlder(oldest)}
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
            {selected
              ? `${selected.name}, ${dayOf(selected.time)} ${timeOf(selected.time)}`
              : 'Version history'}
          </h2>
          {selected && (
            <Button
              size="sm"
              className="ml-auto"
              title="Brings all files of this version back. The current text is saved first."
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
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <p role="status" className={history.message ? 'mb-3 font-medium' : ''}>
            {history.message}
          </p>
          {selected && !changes && <p className="text-muted-foreground">Comparing...</p>}
          {selected && changes && (
            <VersionChanges
              changes={changes}
              busy={busy}
              onRestoreFile={(file) => void history.restoreVersion(selected.id, file)}
              onRestorePassage={(file, passage) => void history.restorePassage(file, passage)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
