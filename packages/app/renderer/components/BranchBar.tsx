/**
 * The branches that end at the selected version, with buttons to go to one, to merge it into the
 * current one, to rename it and to start another one here.
 */

import { GitBranchPlus, GitMerge } from 'lucide-react';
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

/** Tells whether a version is in the history of another one. Only knows the listed versions. */
function isIn(versions: Version[], id: string, newest: string): boolean {
  const reached = new Set([newest]);
  // Every version is listed before the ones it was made from.
  for (const version of versions) {
    if (reached.has(version.id)) for (const parent of version.parents) reached.add(parent);
  }
  return reached.has(id);
}

/** Draws the bar. */
export function BranchBar({ list, version, history }: BranchBarProps) {
  /** The branch that gets a name now: its id, or null for a new one. Null without a form. */
  const [naming, setNaming] = useState<{ branch: string | null } | null>(null);
  const [name, setName] = useState('');
  const { busy } = history;
  const ending = list.branches.filter(({ newest }) => newest === version.id);
  const { current } = list;
  const isMerged = current !== null && isIn(list.versions, version.id, current.newest);
  const isHere = version.id === current?.newest;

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
            {branch.id === current?.id ? 'You are on the branch ' : 'Newest on the branch '}
            <strong>{branch.name}</strong>
            {branch.id !== current?.id && isMerged && `, which is in ${current.name} already`}
          </span>
          {branch.id !== current?.id && (
            <Button
              size="sm"
              disabled={busy}
              title="Shows the text of this branch, and you go on there. The current text is saved first."
              onClick={() => void history.switchBranch(branch.id)}
            >
              Go to {branch.name}
            </Button>
          )}
          {current && branch.id !== current.id && !isMerged && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              title={`Adds the changes of ${branch.name} to ${current.name}. Both stay in the history.`}
              onClick={() => void history.startMerge(branch.id)}
            >
              <GitMerge /> Merge into {current.name}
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
