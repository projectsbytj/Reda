/**
 * What Reda shows while no folder is open, for example the first time.
 */

import { BookOpen, Copy, FilePlus, Folder, FolderOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RecentFolder } from '../../shared/api.ts';
import icon from '../../resources/icon.svg';
import { Button } from './ui/button.tsx';

interface WelcomePageProps {
  onNew: () => void;
  onChoose: () => void;
  onRecent: (id: string) => void;
  onSample: () => void;
  onOpenCopy: () => void;
  onError: (error: unknown) => void;
}

/** Draws the page. */
export function WelcomePage({
  onNew,
  onChoose,
  onRecent,
  onSample,
  onOpenCopy,
  onError,
}: WelcomePageProps) {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  useEffect(() => {
    window.reda.recentFolders().then(setRecent, onError);
  }, [onError]);

  return (
    <div className="absolute inset-x-2 inset-y-0 z-10 flex items-center justify-center overflow-auto border-2 bg-background p-6">
      <div className="w-full max-w-lg">
        <div className="flex items-center gap-4">
          <img src={icon} alt="" className="size-16" />
          <div>
            <h1 className="text-2xl font-semibold">Welcome to Reda</h1>
            <p className="text-muted-foreground">
              Write LaTeX documents, with or without the code.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-2">
          <Button onClick={onNew}>
            <FilePlus /> New document
          </Button>
          <Button onClick={onChoose} variant="outline">
            <FolderOpen /> Open a folder
          </Button>
          <Button onClick={onSample} variant="outline">
            <BookOpen /> Try the sample document
          </Button>
          <Button onClick={onOpenCopy} variant="outline">
            <Copy /> Open from a second copy
          </Button>
        </div>
        <p className="mt-3 text-muted-foreground">
          A folder holds one document with its images and references. Reda works on the normal files
          in it, so other programs can use them too.
        </p>

        {recent.length > 0 && (
          <>
            <h2 className="mt-6 mb-1 font-semibold">Recent folders</h2>
            <ul>
              {recent.map(({ id, name, location }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onRecent(id)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Folder className="size-4 shrink-0" />
                    <span className="shrink-0">{name}</span>
                    <span className="truncate text-xs text-muted-foreground">{location}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
