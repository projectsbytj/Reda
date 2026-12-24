/**
 * A window with a search field and a list, used with the keyboard or the mouse.
 */

import { cn } from 'cn';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface SearchRow {
  id: string;
  name: ReactNode;
  details: string;
  /** Shown at the right side, such as a shortcut. */
  aside?: string | undefined;
  /** True for a row that can be read but not chosen. */
  isOff?: boolean;
}

interface SearchDialogProps<Row extends SearchRow> {
  /** What the window is for, for screen readers. */
  label: string;
  placeholder: string;
  /** What is typed in the search field. */
  query: string;
  onQuery: (query: string) => void;
  rows: Row[];
  /** Shown instead of the list when there are no rows. */
  empty: string;
  /** More about the selected row, below the list. */
  footer?: (active: Row | undefined) => ReactNode;
  onPick: (row: Row) => void;
  onClose: () => void;
}

/** Shows the window above the rest of Reda. */
export function SearchDialog<Row extends SearchRow>({
  label,
  placeholder,
  query,
  onQuery,
  rows,
  empty,
  footer,
  onPick,
  onClose,
}: SearchDialogProps<Row>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const [active, setActive] = useState(0);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, rows]);

  const pick = (row: Row | undefined) => {
    if (!row || row.isOff) return;
    // While the window is open, nothing behind it can get the focus. Not later than this, or
    // keys that are pressed right away would come first.
    dialog.current?.close();
    onPick(row);
  };

  return (
    <dialog
      ref={dialog}
      aria-label={label}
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
          placeholder={placeholder}
          value={query}
          onChange={({ target }) => {
            onQuery(target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (step) setActive((now) => Math.max(Math.min(now + step, rows.length - 1), 0));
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
              aria-disabled={row.isOff}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(row)}
              className={cn(
                'flex items-center gap-3 rounded-xs px-2 py-1.5',
                row.isOff ? 'text-muted-foreground' : 'cursor-pointer',
                index === active && 'bg-accent',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{row.name}</span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{row.details}</span>
              </span>
              {row.aside && (
                <kbd className="shrink-0 font-sans text-xs text-muted-foreground">{row.aside}</kbd>
              )}
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="px-3 pb-3 text-muted-foreground">{empty}</p>}
        {footer?.(rows[active])}
      </div>
    </dialog>
  );
}
