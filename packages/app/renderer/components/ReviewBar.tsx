/**
 * The bar about the changes by an AI assistant that the user has not decided about.
 */

import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ReviewedFile } from '@reda/core/browser';
import { Button } from './ui/button.tsx';

/** One change. A new file is one as a whole, with the id null. */
export interface ReviewPlace {
  file: string;
  id: string | null;
}

/** Lists the changes of all files, one after the other. */
export const placesOf = (files: readonly ReviewedFile[]): ReviewPlace[] =>
  files.flatMap(({ file, isNew, changes }): ReviewPlace[] =>
    isNew ? [{ file, id: null }] : changes.map(({ id }) => ({ file, id })),
  );

interface ReviewBarProps {
  files: readonly ReviewedFile[];
  /** The change that the user looks at; null before the review has started. */
  place: ReviewPlace | null;
  onShow: (place: ReviewPlace) => void;
  onDecide: (isKept: boolean) => void;
  onDecideAll: (isKept: boolean) => void;
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** Shows the bar, or nothing when every change is decided. */
export function ReviewBar({ files, place, onShow, onDecide, onDecideAll }: ReviewBarProps) {
  const places = placesOf(files);
  if (places.length === 0) return null;
  const index = places.findIndex(({ file, id }) => file === place?.file && id === place.id);
  const step = (by: number) => onShow(places[(index + by + places.length) % places.length]!);

  return (
    <div
      role="region"
      aria-label="Changes by the assistant"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-banner px-3 py-1.5"
    >
      <span className="flex-1 text-banner-foreground">
        {place === null || index === -1
          ? `The assistant made ${count(places.length, 'change')} in ${count(files.length, 'file')}.`
          : place.id === null
            ? `Change ${index + 1} of ${places.length}: ${place.file} is a new file.`
            : `Change ${index + 1} of ${places.length}`}
      </span>
      {place === null || index === -1 ? (
        <Button size="sm" onClick={() => onShow(places[0]!)}>
          Review
        </Button>
      ) : (
        <>
          {place.id === null && (
            <>
              <Button size="sm" onClick={() => onDecide(true)}>
                Keep file
              </Button>
              <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
                Delete file
              </Button>
            </>
          )}
          <Button size="icon" variant="ghost" title="Previous change" onClick={() => step(-1)}>
            <ChevronUp />
          </Button>
          <Button size="icon" variant="ghost" title="Next change" onClick={() => step(1)}>
            <ChevronDown />
          </Button>
        </>
      )}
      <Button size="sm" variant="outline" onClick={() => onDecideAll(true)}>
        Keep all
      </Button>
      <Button size="sm" variant="outline" onClick={() => onDecideAll(false)}>
        Undo all
      </Button>
    </div>
  );
}
