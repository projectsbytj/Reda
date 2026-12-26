/**
 * The window that lists the projects in a folder with second copies and brings one back.
 */

import { Folder, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FoundCopies, FoundCopy } from '@reda/core/browser';
import { Button } from './ui/button.tsx';

interface OpenCopyDialogProps {
  /** Brings a project back and opens it. Returns false if the user cancels. */
  onOpen: (id: string) => Promise<boolean>;
  onClose: () => void;
}

/** Says when a copy was made, and on which computer. */
function describe({ lastCopy, isComplete, computer }: FoundCopy): string {
  const time =
    lastCopy === null
      ? 'Never completed'
      : new Date(lastCopy).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return [
    time,
    computer && `from ${computer}`,
    !isComplete && lastCopy !== null && 'a newer copy was interrupted, so some files may be newer',
  ]
    .filter(Boolean)
    .join(', ');
}

/** Shows the window. */
export function OpenCopyDialog({ onOpen, onClose }: OpenCopyDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<FoundCopies | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const show = (reason: unknown) =>
    setError(reason instanceof Error ? reason.message : String(reason));
  useEffect(() => {
    dialog.current?.showModal();
    window.reda.findCopies().then(setFound, show);
  }, []);

  const chooseFolder = async () => {
    setError(null);
    const other = await window.reda.findCopiesElsewhere();
    if (other) setFound(other);
  };
  const open = async (id: string) => {
    setError(null);
    setIsBusy(true);
    try {
      if (await onOpen(id)) dialog.current?.close();
    } catch (reason) {
      show(reason);
    }
    setIsBusy(false);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="open-copy-title"
      onClose={onClose}
      onCancel={(event) => {
        // The files are being copied, and the window shows whether that works.
        if (isBusy) event.preventDefault();
      }}
      className="m-auto max-h-[85vh] w-[min(36rem,92vw)] overflow-y-auto rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id="open-copy-title" className="text-lg font-semibold">
          Open from a second copy
        </h2>
        <Button
          variant="ghost"
          size="icon"
          title="Close"
          disabled={isBusy}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </Button>
      </div>
      <p className="mt-2 text-muted-foreground">
        Reda copies the project with its version history into a new folder, and asks where that
        folder should go. Nothing is replaced, and the second copy stays as it is.
      </p>
      <div className="mt-3 flex min-w-0 items-center gap-2">
        <span className="truncate" title={found?.folder}>
          {found ? found.folder : 'Choose the folder with your second copies.'}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={() => void chooseFolder().catch(show)}
        >
          Choose a folder
        </Button>
      </div>
      {found && (
        <ul className="mt-3 border-t pt-2" aria-label="Second copies">
          {found.copies.map((copy) => (
            <li key={copy.id}>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void open(copy.id)}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <Folder className="size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate">{copy.name}</span>
                  <span className="block text-xs text-muted-foreground">{describe(copy)}</span>
                </span>
              </button>
            </li>
          ))}
          {found.copies.length === 0 && (
            <li className="text-muted-foreground">There are no second copies in this folder.</li>
          )}
        </ul>
      )}
      {isBusy && (
        <p role="status" className="mt-3">
          Copying the project...
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-destructive">
          {error}
        </p>
      )}
    </dialog>
  );
}
