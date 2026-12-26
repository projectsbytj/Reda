/**
 * The button that opens a folder, with a list of the folders that were open before.
 */

import { BookOpen, ChevronDown, Copy, Folder, FolderOpen } from 'lucide-react';
import { useRef, useState } from 'react';
import type { RecentFolder } from '../../shared/api.ts';
import { Button } from './ui/button.tsx';

interface FolderMenuProps {
  onChoose: () => void;
  onRecent: (id: string) => void;
  onSample: () => void;
  onOpenCopy: () => void;
  onError: (error: unknown) => void;
}

const ITEM =
  'flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent [&_svg]:size-4 [&_svg]:shrink-0';

/** Draws the button and its menu. */
export function FolderMenu({ onChoose, onRecent, onSample, onOpenCopy, onError }: FolderMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const [recent, setRecent] = useState<RecentFolder[]>([]);

  const run = (action: () => void) => () => {
    menu.current?.hidePopover();
    action();
  };

  return (
    <div className="flex shrink-0">
      <Button
        variant="outline"
        size="sm"
        className="rounded-r-none"
        title="Open a folder (Ctrl+O)"
        onClick={onChoose}
      >
        <FolderOpen /> Open folder
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="rounded-l-none border-l-0 px-1 [anchor-name:--folder-menu]"
        aria-label="Recent folders"
        title="Recent folders"
        // The browser opens and closes the menu, also with Escape or a click elsewhere.
        popoverTarget="folder-menu"
      >
        <ChevronDown />
      </Button>
      <div
        ref={menu}
        id="folder-menu"
        popover="auto"
        onToggle={(event) => {
          // Another window may have opened a folder since, so ask every time.
          if (event.newState === 'open') window.reda.recentFolders().then(setRecent, onError);
        }}
        className="inset-auto m-0 mt-1 w-80 rounded-md border bg-background p-1 text-foreground shadow-lg [left:anchor(right)] [position-anchor:--folder-menu] [top:anchor(bottom)] [transform:translateX(-7.5rem)]"
      >
        {recent.map(({ id, name, location }) => (
          <button
            key={id}
            type="button"
            title={location}
            className={ITEM}
            onClick={run(() => onRecent(id))}
          >
            <Folder />
            <span className="min-w-0">
              <span className="block truncate">{name}</span>
              <span className="block truncate text-xs text-muted-foreground">{location}</span>
            </span>
          </button>
        ))}
        {recent.length > 0 && <hr className="my-1" />}
        <button type="button" className={ITEM} onClick={run(onSample)}>
          <BookOpen /> Open the sample document
        </button>
        <button type="button" className={ITEM} onClick={run(onOpenCopy)}>
          <Copy /> Open from a second copy
        </button>
      </div>
    </div>
  );
}
