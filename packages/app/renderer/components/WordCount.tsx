/**
 * The number of words in the status bar, with a limit for the document. A click opens the
 * limit.
 */

import { cn } from 'cn';
import { useId, useRef, useState } from 'react';
import type { LengthLimit } from '@reda/core/browser';
import { Button } from './ui/button.tsx';

interface WordCountProps {
  words: number;
  /** Words in the selection; 0 without one. */
  selected: number;
  /** Pages of the PDF, or null if there is none. */
  pages: number | null;
  limit: LengthLimit | null;
  onChangeLimit: (limit: LengthLimit | null) => void;
}

const show = (value: number) => value.toLocaleString('en-US');
const withUnit = (value: number, unit: 'word' | 'page') =>
  `${show(value)} ${unit}${value === 1 ? '' : 's'}`;

/** Draws the count. */
export function WordCount({ words, selected, pages, limit, onChangeLimit }: WordCountProps) {
  const id = useId();
  const popover = useRef<HTMLFormElement>(null);
  const [unit, setUnit] = useState<LengthLimit['unit'] | 'none'>('none');
  const [value, setValue] = useState('');

  const used = limit?.unit === 'pages' ? pages : words;
  const isOver = limit !== null && used !== null && used > limit.value;
  const total =
    limit?.unit === 'words'
      ? `${show(words)} of ${withUnit(limit.value, 'word')}`
      : withUnit(words, 'word');

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        style={{ anchorName: '--word-count' }}
        title="Words in the text, with headings and captions, but without equations, tables and citations. Click to set a limit."
        className={cn(
          'rounded-xs px-1 tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
          isOver && 'text-destructive',
        )}
      >
        {selected > 0 && `${show(selected)} selected, `}
        {total}
        {limit?.unit === 'pages' &&
          pages !== null &&
          `, ${show(pages)} of ${withUnit(limit.value, 'page')}`}
      </button>
      <form
        ref={popover}
        id={id}
        popover="auto"
        aria-label="Limit"
        // Before it opens, because onToggle comes a moment later and could undo a quick choice.
        onBeforeToggle={({ newState }) => {
          if (newState !== 'open') return;
          setUnit(limit?.unit ?? 'none');
          setValue(limit ? String(limit.value) : '');
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const number = Math.round(Number(value));
          onChangeLimit(unit === 'none' || !(number > 0) ? null : { unit, value: number });
          popover.current?.hidePopover();
        }}
        style={{
          positionAnchor: '--word-count',
          bottom: 'anchor(top)',
          left: 'anchor(left)',
        }}
        className="inset-auto m-0 mb-1 rounded-md border bg-background p-3 text-sm text-foreground shadow-lg"
      >
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-unit`}>Limit</label>
          <select
            id={`${id}-unit`}
            value={unit}
            onChange={({ target }) => setUnit(target.value as typeof unit)}
            className="h-7 rounded-xs border border-input bg-background px-1"
          >
            <option value="none">None</option>
            <option value="words">Words</option>
            <option value="pages">Pages</option>
          </select>
          {unit !== 'none' && (
            <input
              type="number"
              min={1}
              required
              autoFocus
              aria-label={unit === 'words' ? 'Most words' : 'Most pages'}
              value={value}
              onChange={({ target }) => setValue(target.value)}
              className="h-7 w-24 rounded-xs border border-input bg-background px-2"
            />
          )}
          <Button type="submit" size="sm">
            Set
          </Button>
        </div>
      </form>
    </>
  );
}
