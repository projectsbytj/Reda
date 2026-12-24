/**
 * The headings of the open document, in the order of the PDF.
 */

import { targetTitle, type PlacedTarget } from '@reda/core/browser';

interface OutlineProps {
  headings: readonly PlacedTarget[];
  onGoTo: (heading: PlacedTarget) => void;
}

/** Shows every heading; a click jumps to it. */
export function Outline({ headings, onGoTo }: OutlineProps) {
  // The largest headings are at the left edge, whether they are chapters or sections.
  const top = Math.min(...headings.map(({ level }) => level ?? 0));
  return (
    <nav aria-label="Outline" className="h-full overflow-y-auto border-t p-2">
      <h2 className="px-2 pb-1 text-xs text-muted-foreground">Outline</h2>
      {headings.length === 0 && (
        <p className="px-2 text-xs text-muted-foreground">Headings appear here.</p>
      )}
      <ul>
        {headings.map((heading, index) => {
          const title = targetTitle(heading) || 'Untitled';
          return (
            <li key={index}>
              <button
                type="button"
                title={title}
                onClick={() => onGoTo(heading)}
                style={{ paddingLeft: `${0.5 + ((heading.level ?? 0) - top) * 0.9}rem` }}
                className="flex w-full gap-2 rounded-md py-0.5 pr-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                {heading.number && (
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {heading.number}
                  </span>
                )}
                <span className="truncate">{title}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
