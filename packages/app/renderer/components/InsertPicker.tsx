/**
 * The window to choose what a reference points to, or which source to cite.
 */

import { cn } from 'cn';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  findDoi,
  searchSources,
  searchTargets,
  targetLabel,
  targetTitle,
  type BibliographyEntry,
  type PlacedTarget,
} from '@reda/core/browser';
import { drawFormula } from '../editor/visual/mathRendering.ts';

/** What the window offers. */
export type PickerContents =
  | { kind: 'reference'; targets: PlacedTarget[] }
  | { kind: 'citation'; sources: readonly BibliographyEntry[]; canAdd: boolean };

export type Picked =
  | { kind: 'target'; target: PlacedTarget }
  | { kind: 'source'; key: string }
  | { kind: 'doi'; doi: string };

interface InsertPickerProps {
  contents: PickerContents;
  onPick: (picked: Picked) => void;
  onClose: () => void;
}

interface Row {
  id: string;
  name: ReactNode;
  details: string;
  picked: Picked;
}

/** Drawing thousands of rows would make typing slow, and nobody reads that many. */
const MAX_ROWS = 100;

/** Draws the equation, or its code if that is not possible. */
function Equation({ latex }: { latex: string }) {
  const html = useMemo(() => drawFormula(latex, false, {}), [latex]);
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code>{latex}</code>;
}

function rowsOf(contents: PickerContents, query: string): Row[] {
  if (contents.kind === 'reference') {
    return searchTargets(contents.targets, query).map((target) => {
      const title = targetTitle(target);
      return {
        id: `${target.file}:${target.labelAt}`,
        name: target.kind === 'equation' ? <Equation latex={title} /> : title,
        details: targetLabel(target),
        picked: { kind: 'target', target },
      };
    });
  }
  const doi = findDoi(query);
  if (doi && contents.canAdd) {
    const picked: Picked = { kind: 'doi', doi };
    return [{ id: doi, name: 'Look up this source and cite it', details: doi, picked }];
  }
  return searchSources(contents.sources, query).map(({ key, title, author, year }) => ({
    id: key,
    name: title || key,
    details: [author, year].filter(Boolean).join(', '),
    picked: { kind: 'source', key },
  }));
}

/** Shows the window above the rest of Reda. */
export function InsertPicker({ contents, onPick, onClose }: InsertPickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(() => rowsOf(contents, query), [contents, query]);
  const rows = all.slice(0, MAX_ROWS);
  const isReference = contents.kind === 'reference';
  const isEmpty = isReference ? contents.targets.length === 0 : contents.sources.length === 0;

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (row: Row | undefined) => {
    if (!row) return;
    // While the window is open, nothing behind it can get the focus.
    dialog.current?.close();
    onPick(row.picked);
  };

  return (
    <dialog
      ref={dialog}
      aria-label={isReference ? 'Insert a reference' : 'Insert a citation'}
      onClose={onClose}
      onClick={(event) => {
        // Only the dark area around the window is the dialog itself.
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="mx-auto mt-[12vh] w-[min(38rem,92vw)] rounded-md border bg-background p-0 text-foreground backdrop:bg-black/40"
    >
      <div className="flex max-h-[70vh] flex-col">
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={rows[active] ? `${id}-${active}` : undefined}
          aria-label="Search"
          placeholder={
            isReference ? 'Search by number, caption or heading' : 'Search by author or title'
          }
          value={query}
          onChange={({ target }) => {
            setQuery(target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (step) setActive((now) => Math.min(Math.max(now + step, 0), rows.length - 1));
            else if (event.key === 'Enter') pick(rows[active]);
            else return;
            event.preventDefault();
          }}
          className="border-b bg-background px-3 py-2.5 outline-none"
        />
        <ul ref={list} id={`${id}-list`} role="listbox" className="overflow-y-auto p-1">
          {rows.map((row, index) => (
            <li
              key={row.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(row)}
              className={cn(
                'cursor-pointer rounded-xs px-2 py-1.5',
                index === active && 'bg-accent',
              )}
            >
              <span className="block truncate">{row.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{row.details}</span>
            </li>
          ))}
        </ul>
        {rows.length === 0 && (
          <p className="px-3 pb-3 text-muted-foreground">
            {!isEmpty
              ? 'Nothing found.'
              : isReference
                ? 'There is no figure, table, equation or section to refer to yet.'
                : 'This document has no sources yet.'}
          </p>
        )}
        {!isReference && contents.canAdd && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            For a new source, paste its DOI, such as 10.1038/171737a0.
          </p>
        )}
      </div>
    </dialog>
  );
}
