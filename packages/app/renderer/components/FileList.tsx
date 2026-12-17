/**
 * The list of LaTeX files in the open folder.
 */

import { cn } from 'cn';
import { FileText } from 'lucide-react';

interface FileListProps {
  files: string[];
  openFile: string | null;
  /** Files with an error, which get a red dot. */
  filesWithErrors: ReadonlySet<string>;
  onOpen: (file: string) => void;
}

/** Shows every file; a click opens it. */
export function FileList({ files, openFile, filesWithErrors, onOpen }: FileListProps) {
  return (
    <nav aria-label="Files" className="h-full overflow-y-auto p-2">
      {files.length === 0 && (
        <p className="p-2 text-muted-foreground">This folder has no LaTeX files.</p>
      )}
      <ul>
        {files.map((file) => {
          const name = file.slice(file.lastIndexOf('/') + 1);
          const folder = file.slice(0, -name.length);
          return (
            <li key={file}>
              <button
                type="button"
                title={file}
                aria-current={file === openFile}
                onClick={() => onOpen(file)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  file === openFile && 'bg-accent font-medium',
                )}
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  {folder && <span className="text-muted-foreground">{folder}</span>}
                  {name}
                </span>
                {filesWithErrors.has(file) && (
                  <span
                    role="img"
                    aria-label="has errors"
                    className="ml-auto size-2 shrink-0 rounded-full bg-destructive"
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
