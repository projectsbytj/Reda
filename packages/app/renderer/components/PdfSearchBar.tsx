/**
 * The search field of the PDF preview. It lies on top of the pages, so they do not move.
 */

import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { Ref } from 'react';
import type { SearchResult } from '../pdf/pdfSearch.ts';
import { Button } from './ui/button.tsx';

interface PdfSearchBarProps {
  ref: Ref<HTMLInputElement>;
  query: string;
  /** Null while nothing is searched. */
  result: SearchResult | null;
  onQuery: (query: string) => void;
  /** Goes to the next result (1) or the previous one (-1). */
  onStep: (direction: 1 | -1) => void;
  onClose: () => void;
}

/** Says how many results there are, such as "3 of 12". */
function describe(result: SearchResult | null): string {
  if (!result) return '';
  if (result.count === 0) return result.isComplete ? 'Not found' : 'Searching';
  return `${result.number} of ${result.count}${result.isComplete ? '' : '...'}`;
}

/** Shows the field, the number of results and the buttons. */
export function PdfSearchBar({ ref, query, result, onQuery, onStep, onClose }: PdfSearchBarProps) {
  const isEmpty = !result || result.count === 0;
  return (
    <div
      role="search"
      className="absolute top-2 right-5 left-2 z-10 ml-auto flex max-w-80 items-center gap-0.5 border bg-background p-1 shadow-md"
    >
      <input
        ref={ref}
        autoFocus
        aria-label="Find in the PDF"
        placeholder="Find in the PDF"
        value={query}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => onQuery(target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const step = { ArrowDown: 1, ArrowUp: -1, Enter: event.shiftKey ? -1 : 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          onStep(step === 1 ? 1 : -1);
        }}
        className="min-w-0 flex-1 bg-background px-1.5 py-0.5 outline-none"
      />
      <span role="status" className="px-1 text-xs text-muted-foreground tabular-nums">
        {describe(result)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        title="Previous (Shift+Enter)"
        disabled={isEmpty}
        onClick={() => onStep(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Next (Enter)"
        disabled={isEmpty}
        onClick={() => onStep(1)}
      >
        <ChevronDown />
      </Button>
      <Button variant="ghost" size="icon" title="Close the search (Escape)" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}
