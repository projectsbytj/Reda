/**
 * The part of the settings about second copies of projects in another place.
 */

import { useState } from 'react';
import type { SecondCopyState } from '@reda/core/browser';
import { Button } from './ui/button.tsx';

/** How many files are listed that are not in the copy. */
const MAX_LISTED = 20;

interface CopySettingsProps {
  /** Null until the first answer. */
  state: SecondCopyState | null;
  hasProject: boolean;
  /** Saves the open file, so that the copy has the newest text. */
  onSave: () => Promise<unknown>;
  /** Shows the projects in a folder with copies. */
  onOpenCopy: () => void;
}

/** Describes the last copy in one sentence. */
function describe({ isCopying, lastCopy }: SecondCopyState): string {
  if (isCopying) return 'Copying now...';
  if (lastCopy === null) return 'This project has no second copy yet.';
  const time = new Date(lastCopy).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `Last copy of this project: ${time}`;
}

/** Shows the choices and the last copy. */
export function CopySettings({ state, hasProject, onSave, onOpenCopy }: CopySettingsProps) {
  const [error, setError] = useState<string | null>(null);
  /** Runs an action and shows its problem here, because this window covers the usual place. */
  const run = (action: () => Promise<unknown>) => () => {
    setError(null);
    action().catch((reason: unknown) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  };
  const isOn = state?.isOn ?? false;
  const problem = error ?? state?.problem;
  const leftOut = state?.leftOut ?? [];

  return (
    <section aria-labelledby="copy-title">
      <h3 id="copy-title" className="mt-6 font-semibold">
        Second copy
      </h3>
      <label className="mt-1 flex items-center gap-2">
        <input
          type="checkbox"
          checked={isOn}
          disabled={!state}
          onChange={run(() =>
            // The first time, there is no folder yet.
            !isOn && !state?.folder
              ? window.reda.chooseCopyFolder()
              : window.reda.setSecondCopy(!isOn),
          )}
        />
        Keep a second copy of every project in another place
      </label>
      <p className="mt-1 text-xs text-muted-foreground">
        Use a USB drive, a network drive or a cloud folder. Reda copies all files and the version
        history after each saved version, except .build, .git, node_modules and files that the
        system makes, such as thumbs.db.
      </p>
      {isOn && state && (
        <div className="mt-2 grid gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0">Folder:</span>
            <span className="truncate text-muted-foreground" title={state.folder ?? ''}>
              {state.folder}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Change the folder"
              onClick={run(() => window.reda.chooseCopyFolder())}
            >
              Change
            </Button>
          </div>
          {hasProject && (
            <div className="flex items-center gap-2">
              <span>{describe(state)}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={state.isCopying}
                onClick={run(async () => {
                  await onSave();
                  await window.reda.copyNow();
                })}
              >
                Copy now
              </Button>
            </div>
          )}
          {state.isSameDisk && (
            <p className="text-xs text-muted-foreground">
              This folder is on the same disk as the project. That is fine for a cloud folder such
              as OneDrive or Dropbox. Otherwise choose another drive, because a broken disk would
              take both.
            </p>
          )}
        </div>
      )}
      {problem && (
        <p
          role="alert"
          className={`mt-2 ${!error && state?.isWaiting ? 'text-muted-foreground' : 'text-destructive'}`}
        >
          {problem}
        </p>
      )}
      {leftOut.length > 0 && (
        <details className="mt-2" open={leftOut.length <= 3}>
          <summary>
            {leftOut.length === 1
              ? 'One file is not up to date in the copy'
              : `${leftOut.length} files are not up to date in the copy`}
          </summary>
          <ul className="mt-1 text-xs text-muted-foreground">
            {leftOut.slice(0, MAX_LISTED).map(({ file, reason }) => (
              <li key={file} className="wrap-anywhere">
                {file}: {reason}
              </li>
            ))}
            {leftOut.length > MAX_LISTED && <li>And {leftOut.length - MAX_LISTED} more.</li>}
          </ul>
        </details>
      )}
      <Button variant="outline" size="sm" className="mt-2" onClick={onOpenCopy}>
        Open from a second copy
      </Button>
    </section>
  );
}
