/**
 * The branches that end at the selected version, with buttons to go to one, to rename it and to
 * start another one here.
 */

import { GitBranchPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Version, VersionList } from '@reda/core/browser';
import type { useHistory } from '../state/useHistory.ts';
import { Button } from './ui/button.tsx';

interface BranchBarProps {
  list: VersionList;
  /** The selected version. */
  version: Version;
  history: ReturnType<typeof useHistory>;
}

/** Draws the bar. */
export function BranchBar({ list, version, history }: BranchBarProps) {
  /** The branch that gets a name now: its id, or null for a new one. Null without a form. */
  const [naming, setNaming] = useState<{ branch: string | null } | null>(null);
  const [name, setName] = useState('');
  const { busy } = history;
  const ending = list.branches.filter(({ newest }) => newest === version.id);
  const isHere = version.id === list.current?.newest;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!naming) return;
    // At the place where the user is, the branch starts with the text as it is now.
    const request =
      naming.branch === null
        ? history.startBranch(name, isHere ? undefined : version.id)
        : history.renameBranch(naming.branch, name);
    void request.then((worked) => {
      if (worked) setNaming(null);
    });
  };

  if (naming) {
    const label = naming.branch === null ? 'Name of the new branch' : 'New name of the branch';
    return (
      <form
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          // Only this form closes, not the whole history.
          event.stopPropagation();
          setNaming(null);
        }}
        className="flex items-center gap-1.5 border-b px-3 py-1.5"
      >
        <input
          autoFocus
          value={name}
          onChange={({ target }) => setName(target.value)}
          maxLength={100}
          aria-label={label}
          placeholder="Such as Shorter introduction"
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" size="sm" disabled={busy || name.trim() === ''}>
          {naming.branch === null ? 'Start the branch' : 'Rename'}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setNaming(null)}>
          Cancel
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b px-3 py-1.5 text-xs">
      {ending.length === 0 && (
        <span className="text-muted-foreground">
          After restoring this version, you go on from here on a new branch.
        </span>
      )}
      {ending.map((branch) => (
        <span key={branch.id} className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">
            {branch.id === list.current?.id ? 'You are on the branch ' : 'Newest on the branch '}
            <strong>{branch.name}</strong>
          </span>
          {branch.id !== list.current?.id && (
            <Button
              size="sm"
              disabled={busy}
              title="Shows the text of this branch, and you go on there. The current text is saved first."
              onClick={() => void history.switchBranch(branch.id)}
            >
              Go to {branch.name}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`Rename ${branch.name}`}
            onClick={() => {
              setName(branch.name);
              setNaming({ branch: branch.id });
            }}
          >
            Rename
          </Button>
        </span>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="ml-auto"
        disabled={busy}
        title="Try something else from here, without changing the other branches."
        onClick={() => {
          setName('');
          setNaming({ branch: null });
        }}
      >
        <GitBranchPlus /> New branch from here
      </Button>
    </div>
  );
}
