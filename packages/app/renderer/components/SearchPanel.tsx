/**
 * The panel "Find in all files": what to look for, the places by file, and replacing all of them.
 */

import { CaseSensitive, WholeWord, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FoundPlace, TextSearch } from '@reda/core/browser';
import type { SearchResult } from '../state/useFiles.ts';
import { Button } from './ui/button.tsx';

const FIELD =
  'h-7 min-w-0 flex-1 rounded-xs border border-input bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface SearchPanelProps {
  search: TextSearch;
  onSearch: (search: TextSearch) => void;
  /** Null while Reda is searching. */
  result: SearchResult | null;
  /** Changes when the user presses the shortcut again. */
  focusCount: number;
  onOpen: (file: string, place: FoundPlace, search: TextSearch) => void;
  onReplaceAll: (result: SearchResult, replacement: string) => Promise<void>;
  onClose: () => void;
}

const count = (number: number, thing: string) => `${number} ${thing}${number === 1 ? '' : 's'}`;

/** Shows the panel above the editor. */
export function SearchPanel({
  search,
  onSearch,
  result,
  focusCount,
  onOpen,
  onReplaceAll,
  onClose,
}: SearchPanelProps) {
  const field = useRef<HTMLInputElement>(null);
  const [replacement, setReplacement] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  /** The last result, so that the list does not blink while a new one is on its way. */
  const [last, setLast] = useState(result);
  if (result && result !== last) setLast(result);
  const { found, search: searched } = result ?? last ?? { found: null, search };
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [focusCount]);

  const listed = found?.files.reduce((sum, { places }) => sum + places.length, 0) ?? 0;
  const canReplace = result !== null && result.found.count > 0 && !isBusy;
  const replace = async () => {
    if (!result || !canReplace) return;
    setIsBusy(true);
    await onReplaceAll(result, replacement);
    setIsBusy(false);
  };

  return (
    <section
      aria-label="Find in all files"
      className="flex max-h-[55%] shrink-0 flex-col border-b bg-muted/40 px-3 py-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Find in all files</h2>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-6"
          title="Close (Escape)"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          ref={field}
          aria-label="Find"
          placeholder="Find"
          value={search.text}
          onChange={({ target }) => onSearch({ ...search, text: target.value })}
          className={FIELD}
        />
        <Button
          variant="ghost"
          size="icon"
          title="Match case"
          aria-label="Match case"
          aria-pressed={search.matchCase}
          className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => onSearch({ ...search, matchCase: !search.matchCase })}
        >
          <CaseSensitive />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Whole words only"
          aria-label="Whole words only"
          aria-pressed={search.wholeWord}
          className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => onSearch({ ...search, wholeWord: !search.wholeWord })}
        >
          <WholeWord />
        </Button>
      </div>
      <form
        className="mt-1.5 flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void replace();
        }}
      >
        <input
          aria-label="Replace with"
          placeholder="Replace with"
          value={replacement}
          onChange={({ target }) => setReplacement(target.value)}
          className={FIELD}
        />
        <Button
          type="submit"
          size="sm"
          title="Reda saves a version first, so you can go back"
          disabled={!canReplace}
        >
          {found && found.count > 1 ? `Replace all ${found.count}` : 'Replace'}
        </Button>
      </form>

      {search.text !== '' && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {!found || searched.text === ''
            ? 'Searching...'
            : found.count === 0
              ? 'Nothing found.'
              : `${count(found.count, 'place')} in ${count(found.files.length, 'file')}` +
                (listed < found.count ? `. The first ${listed} are listed.` : '')}
          {found && found.unreadable.length > 0 && (
            <span className="block">
              Not searched, because it is not saved as UTF-8: {found.unreadable.join(', ')}
            </span>
          )}
        </p>
      )}
      {search.text !== '' && found && found.count > 0 && (
        <div className="mt-1 min-h-0 overflow-y-auto">
          {found.files.map(({ file, count: total, places }) => (
            <section key={file} aria-label={file} className="mb-1.5">
              <h3 className="sticky top-0 bg-background px-1 text-xs font-semibold">
                {file} <span className="font-normal text-muted-foreground">({total})</span>
              </h3>
              <ul>
                {places.map((place) => (
                  <li key={place.from}>
                    <button
                      type="button"
                      onClick={() => onOpen(file, place, searched)}
                      className="flex w-full gap-2 px-1 py-0.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                    >
                      <span className="w-8 shrink-0 text-right text-xs text-muted-foreground">
                        {place.line}
                      </span>
                      <span className="min-w-0 flex-1 truncate whitespace-pre">
                        {place.before}
                        <mark className="bg-(--selection) text-foreground">{place.match}</mark>
                        {place.after}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
