/**
 * The window for a new document: a template, a title, an author, the paper and a place.
 */

import { cn } from 'cn';
import { FileText, FolderPlus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Paper } from '@reda/core/browser';
import type { NewDocument, NewDocumentOptions } from '../../shared/api.ts';
import article from '../../templates/article/preview.png';
import blank from '../../templates/blank/preview.png';
import report from '../../templates/report/preview.png';
import techMemo from '../../templates/tech-memo/preview.png';
import { Button } from './ui/button.tsx';

/** The first page of each built-in template; made by scripts/make-template-previews.mjs. */
const PREVIEWS: Readonly<Record<string, string>> = {
  article,
  blank,
  report,
  'tech-memo': techMemo,
};

const FIELD = 'w-full rounded-xs border border-input bg-background px-2 py-1';

interface NewDocumentDialogProps {
  /** Creates and opens the document. Throws if that fails, and the window stays open. */
  onCreate: (document: NewDocument) => Promise<void>;
  /** Called after a document was created and this window has closed. */
  onCreated: () => void;
  onClose: () => void;
}

/** Shows the window above the rest of Reda. */
export function NewDocumentDialog({ onCreate, onCreated, onClose }: NewDocumentDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<NewDocumentOptions | null>(null);
  const [template, setTemplate] = useState('report');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [paper, setPaper] = useState<Paper>('a4paper');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** A template of the user keeps the paper that it has. */
  const isOwn = options?.templates.some(({ id, isOwn }) => isOwn && id === template) ?? false;

  const show = (reason: unknown) =>
    setError(reason instanceof Error ? reason.message : String(reason));

  useEffect(() => {
    dialog.current?.showModal();
    window.reda.newDocumentOptions().then((loaded) => {
      setOptions(loaded);
      setAuthor(loaded.author);
      setPaper(loaded.paper);
    }, show);
  }, []);

  const create = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await onCreate({ template, title, author, paper: isOwn ? null : paper });
      // Closing gives the focus back to the button that opened this window.
      dialog.current?.close();
      onCreated();
    } catch (reason) {
      show(reason);
    } finally {
      setIsBusy(false);
    }
  };

  const changeLocation = async () => {
    const location = await window.reda.chooseLocation();
    if (location) setOptions((current) => current && { ...current, location });
  };

  const addTemplate = async () => {
    setError(null);
    const added = await window.reda.addTemplate();
    if (!added) return;
    setOptions((current) => current && { ...current, templates: [...current.templates, added] });
    setTemplate(added.id);
  };

  const removeTemplate = async (id: string) => {
    await window.reda.removeTemplate(id);
    setOptions(
      (current) =>
        current && { ...current, templates: current.templates.filter((one) => one.id !== id) },
    );
    setTemplate((chosen) => (chosen === id ? 'report' : chosen));
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="new-document-title"
      onClose={onClose}
      className="m-auto max-h-[90vh] w-[min(46rem,92vw)] overflow-y-auto rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id="new-document-title" className="text-lg font-semibold">
          New document
        </h2>
        <Button variant="ghost" size="icon" title="Close" onClick={() => dialog.current?.close()}>
          <X />
        </Button>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!isBusy) void create();
        }}
      >
        <fieldset className="mt-3">
          <legend className="mb-2">Template</legend>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
            {options?.templates.map(({ id, name, description, isOwn }) => (
              <div key={id} className="relative">
                <label
                  title={description || name}
                  className={cn(
                    'flex h-full cursor-pointer flex-col gap-2 border-2 p-2 hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring',
                    id === template && 'border-primary bg-accent',
                  )}
                >
                  <input
                    type="radio"
                    name="template"
                    value={id}
                    checked={id === template}
                    onChange={() => setTemplate(id)}
                    className="sr-only"
                  />
                  {PREVIEWS[id] ? (
                    <img src={PREVIEWS[id]} alt="" className="aspect-[210/297] w-full border" />
                  ) : (
                    <span className="flex aspect-[210/297] w-full items-center justify-center border bg-muted">
                      <FileText className="size-8 text-muted-foreground" />
                    </span>
                  )}
                  <span className="truncate text-center text-xs font-medium">{name}</span>
                </label>
                {isOwn && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="absolute top-1 right-1"
                    title={`Remove the template ${name}`}
                    onClick={() => void removeTemplate(id).catch(show)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            title="Keep a copy of a folder, such as the template of a course"
            onClick={() => void addTemplate().catch(show)}
          >
            <FolderPlus /> Add your own template
          </Button>
        </fieldset>

        <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
          <label htmlFor="new-title">Title</label>
          <input
            id="new-title"
            autoFocus
            value={title}
            onChange={({ target }) => setTitle(target.value)}
            className={FIELD}
          />
          <label htmlFor="new-author">Author</label>
          <input
            id="new-author"
            value={author}
            onChange={({ target }) => setAuthor(target.value)}
            className={FIELD}
          />
          <label htmlFor="new-paper">Paper</label>
          <select
            id="new-paper"
            value={isOwn ? '' : paper}
            disabled={isOwn}
            onChange={({ target }) => setPaper(target.value as Paper)}
            className={cn(FIELD, 'disabled:opacity-60')}
          >
            {isOwn && <option value="">As in the template</option>}
            <option value="letterpaper">US Letter (8.5 × 11 inches)</option>
            <option value="a4paper">A4 (210 × 297 mm)</option>
          </select>
          <span>Place</span>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-muted-foreground" title={options?.location}>
              {options?.location}
            </span>
            <Button variant="outline" size="sm" onClick={() => void changeLocation().catch(show)}>
              Change
            </Button>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Reda creates a folder with the title as its name, and puts the document in it.
        </p>

        {error && (
          <p role="alert" className="mt-3 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={!options || isBusy}>
            Create
          </Button>
        </div>
      </form>
    </dialog>
  );
}
