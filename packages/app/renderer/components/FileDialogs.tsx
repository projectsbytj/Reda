/**
 * The windows for a new chapter, for renaming a file and for deleting one. The last two show the
 * lines in other files that name the file, before anything happens.
 */

import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  CHAPTER_FOLDER,
  type ChapterPlace,
  type ChapterPlan,
  type FileUse,
  type FileUses,
} from '@reda/core/browser';
import { Button } from './ui/button.tsx';

const FIELD = 'w-full min-w-0 rounded-xs border border-input bg-background px-2 py-1';

interface FormDialogProps {
  title: string;
  /** What the button at the bottom says. */
  action: string;
  /** False while something is missing. */
  isReady: boolean;
  /** Does it. Throws if that fails, and the window stays open with the message. */
  onSubmit: () => Promise<void>;
  /** Called after it worked and the window has closed. */
  onDone?: (() => void) | undefined;
  onClose: () => void;
  children: ReactNode;
}

/** A window with a form, a place for a message and two buttons. */
function FormDialog({
  title,
  action,
  isReady,
  onSubmit,
  onDone,
  onClose,
  children,
}: FormDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);

  const submit = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await onSubmit();
      // Nothing behind an open window can get the focus, so this comes first.
      dialog.current?.close();
      onDone?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setIsBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(event) => {
        // The files are being changed, and the window shows whether that works.
        if (isBusy) event.preventDefault();
      }}
      className="m-auto max-h-[85vh] w-[min(34rem,92vw)] overflow-y-auto rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id={id} className="min-w-0 text-lg font-semibold wrap-anywhere">
          {title}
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isReady && !isBusy) void submit();
        }}
      >
        <div className="mt-3 grid gap-3">{children}</div>
        {error && (
          <p role="alert" className="mt-3 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={isBusy} onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={!isReady || isBusy}>
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** Lists lines that name a file. */
function Uses({ title, uses }: { title: string; uses: FileUse[] }) {
  if (uses.length === 0) return null;
  return (
    <div>
      <p>{title}</p>
      <ul
        aria-label={title}
        className="mt-1.5 max-h-48 overflow-y-auto border bg-muted/40 px-2 py-1"
      >
        {uses.map(({ file, line, text }) => (
          <li key={`${file}:${line}`} className="py-0.5">
            <span className="text-xs text-muted-foreground">
              {file}, line {line}
            </span>
            <code className="block truncate font-mono text-xs" title={text}>
              {text}
            </code>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface NewChapterDialogProps {
  plan: ChapterPlan;
  onAdd: (title: string, place: ChapterPlace) => Promise<void>;
  onDone: () => void;
  onClose: () => void;
}

/** Asks for the title of a new chapter and its place in the document. */
export function NewChapterDialog({ plan, onAdd, onDone, onClose }: NewChapterDialogProps) {
  const { main, heading, places, suggested } = plan;
  const [title, setTitle] = useState('');
  /** Null as long as the user has not chosen one. */
  const [label, setLabel] = useState<string | null>(null);
  const chosen = places.findIndex((place) => place.label === label);
  const index = chosen === -1 ? suggested : chosen;
  const id = useId();
  return (
    <FormDialog
      title="New chapter"
      action="Add chapter"
      isReady={title.trim() !== ''}
      onSubmit={() => onAdd(title, places[index]!)}
      onDone={onDone}
      onClose={onClose}
    >
      <div>
        <label htmlFor={`${id}-title`}>Title</label>
        <input
          id={`${id}-title`}
          autoFocus
          value={title}
          placeholder="Such as Results"
          onChange={({ target }) => setTitle(target.value)}
          className={`${FIELD} mt-1`}
        />
      </div>
      <div>
        <label htmlFor={`${id}-place`}>Place in {main}</label>
        <select
          id={`${id}-place`}
          value={index}
          onChange={({ target }) => setLabel(places[Number(target.value)]!.label)}
          className={`${FIELD} mt-1`}
        >
          {places.map((place, number) => (
            <option key={number} value={number}>
              {place.label}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-muted-foreground">
        Reda creates a file in the folder {CHAPTER_FOLDER} and adds one line to {main}.
        {heading === 'section' && ' In this kind of document, a chapter is a section.'}
      </p>
    </FormDialog>
  );
}

interface FileDialogProps {
  file: string;
  uses: FileUses;
  onClose: () => void;
}

/** The lines that Reda has to leave alone, with what the user can do about them. */
function LockedUses({ uses }: { uses: FileUse[] }) {
  return (
    <Uses
      title="These lines are in files that are not saved as UTF-8, so Reda cannot change them. Change them yourself:"
      uses={uses.filter(({ canChange }) => !canChange)}
    />
  );
}

/** Asks for the new name of a file, and shows the lines that change with it. */
export function RenameDialog({
  file,
  uses: { uses },
  onRename,
  onClose,
}: FileDialogProps & { onRename: (name: string) => Promise<unknown> }) {
  const oldName = file.slice(file.lastIndexOf('/') + 1);
  const [name, setName] = useState(oldName);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  // The ending stays, so only the part before it is selected.
  useEffect(() => {
    field.current?.focus();
    field.current?.setSelectionRange(0, oldName.lastIndexOf('.'));
  }, [oldName]);
  const changed = uses.filter(({ canChange }) => canChange);
  return (
    <FormDialog
      title={`Rename ${file}`}
      action="Rename"
      isReady={name.trim() !== '' && name.trim() !== oldName}
      onSubmit={async () => void (await onRename(name))}
      onClose={onClose}
    >
      <div>
        <label htmlFor={id}>New name</label>
        <input
          ref={field}
          id={id}
          value={name}
          spellCheck={false}
          onChange={({ target }) => setName(target.value)}
          className={`${FIELD} mt-1`}
        />
      </div>
      <Uses
        title={
          changed.length === 1
            ? 'This line gets the new name too:'
            : 'These lines get the new name too:'
        }
        uses={changed}
      />
      <LockedUses uses={uses} />
      {uses.length === 0 && (
        <p className="text-muted-foreground">No other file names it, so nothing else changes.</p>
      )}
    </FormDialog>
  );
}

/** Asks whether to delete a file, and what happens to the lines that name it. */
export function DeleteDialog({
  file,
  uses: { uses, isMain },
  onDelete,
  onClose,
}: FileDialogProps & { onDelete: (removesLines: boolean) => Promise<void> }) {
  const [removesLines, setRemovesLines] = useState(true);
  // Lines in the file itself go with it.
  const others = uses.filter((use) => use.file !== file);
  const changed = others.filter(({ canChange }) => canChange);
  return (
    <FormDialog
      title={`Delete ${file}?`}
      action="Move to the recycle bin"
      isReady
      onSubmit={() => onDelete(removesLines)}
      onClose={onClose}
    >
      {isMain && (
        <p className="font-medium">
          This is a complete document and not only a part of one. The files that it includes stay.
        </p>
      )}
      <Uses
        title={changed.length === 1 ? 'This line still uses it:' : 'These lines still use it:'}
        uses={changed}
      />
      {changed.length > 0 && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={removesLines}
            onChange={({ target }) => setRemovesLines(target.checked)}
          />
          Remove the file from {changed.length === 1 ? 'this line' : 'these lines'} too
        </label>
      )}
      {changed.length > 0 && !removesLines && (
        <p className="text-muted-foreground">Without the file, the document cannot be compiled.</p>
      )}
      <LockedUses uses={others} />
      <p className="text-muted-foreground">
        Reda saves a version first, so you can bring the file back from the history.
      </p>
    </FormDialog>
  );
}
