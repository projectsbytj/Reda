/**
 * The list of LaTeX files in the open folder, with a menu for each file.
 */

import { cn } from 'cn';
import {
  BookPlus,
  Copy,
  Ellipsis,
  FilePlus,
  FileText,
  FolderOpen,
  Pencil,
  Search,
  Trash2,
} from 'lucide-react';
import { useState, type KeyboardEvent, type MouseEvent } from 'react';

import { Button } from './ui/button.tsx';
import { ContextMenu } from './ui/contextMenu.tsx';

/** What the menu of a file offers. */
export interface FileActions {
  onRename: (file: string) => void;
  onDuplicate: (file: string) => void;
  onShowInFolder: (file: string) => void;
  onDelete: (file: string) => void;
}

interface FileListProps extends FileActions {
  /** Null while no folder is open. */
  files: string[] | null;
  openFile: string | null;
  /** Files with an error, which get a red mark. */
  filesWithErrors: ReadonlySet<string>;
  onOpen: (file: string) => void;
  onNew: () => void;
  onNewChapter: () => void;
  onSearch: () => void;
}

/** Shows every file; a click opens it. */
export function FileList({
  files,
  openFile,
  filesWithErrors,
  onOpen,
  onNew,
  onNewChapter,
  onSearch,
  ...actions
}: FileListProps) {
  /** The file whose menu is open, and where. */
  const [menu, setMenu] = useState<{ file: string; x: number; y: number } | null>(null);

  /** Opens the menu below an element, for the keyboard and for the button. */
  const showBelow = (file: string, element: HTMLElement) => {
    const { left, bottom } = element.getBoundingClientRect();
    setMenu({ file, x: left, y: bottom });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, file: string) => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    showBelow(file, event.currentTarget);
  };
  const onContextMenu = (event: MouseEvent, file: string) => {
    event.preventDefault();
    // Just under the pointer: letting go of the button outside the menu would close it.
    setMenu({ file, x: event.clientX - 2, y: event.clientY - 2 });
  };

  return (
    <nav aria-label="Files" className="h-full overflow-y-auto p-2">
      {files && files.length > 0 && (
        <div className="mb-1 flex items-center">
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 px-2"
            title="Add a chapter in a file of its own"
            disabled={!openFile}
            onClick={onNewChapter}
          >
            <BookPlus /> <span className="truncate">New chapter</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto"
            title="Find in all files (Ctrl+Shift+F)"
            aria-label="Find in all files"
            onClick={onSearch}
          >
            <Search />
          </Button>
        </div>
      )}
      {files?.length === 0 && (
        <div className="grid gap-2 p-2 text-muted-foreground">
          <p>This folder has no LaTeX files.</p>
          <Button variant="outline" size="sm" onClick={onNew}>
            <FilePlus /> New document
          </Button>
        </div>
      )}
      <ul>
        {files?.map((file) => {
          const name = file.slice(file.lastIndexOf('/') + 1);
          const folder = file.slice(0, -name.length);
          return (
            <li
              key={file}
              onContextMenu={(event) => onContextMenu(event, file)}
              className={cn(
                'group flex items-center rounded-md hover:bg-accent',
                (file === openFile || file === menu?.file) && 'bg-accent',
              )}
            >
              <button
                type="button"
                title={file}
                aria-current={file === openFile}
                onClick={() => onOpen(file)}
                onKeyDown={(event) => onKeyDown(event, file)}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  file === openFile && 'font-medium',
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
                    className="ml-auto size-2 shrink-0 bg-destructive"
                  />
                )}
              </button>
              <button
                type="button"
                title="Rename, duplicate, show or delete"
                aria-label={`More for ${file}`}
                aria-haspopup="menu"
                onClick={(event) => showBelow(file, event.currentTarget)}
                onKeyDown={(event) => onKeyDown(event, file)}
                className={cn(
                  'w-0 shrink-0 overflow-hidden rounded-md py-1 outline-none group-focus-within:w-6 group-hover:w-6 focus-visible:ring-2 focus-visible:ring-ring',
                  file === menu?.file && 'w-6',
                )}
              >
                <Ellipsis className="mx-auto size-4" />
              </button>
            </li>
          );
        })}
      </ul>
      {menu && (
        <ContextMenu
          key={menu.file}
          label={menu.file}
          x={menu.x}
          y={menu.y}
          // The menu of another file can be open already.
          onClose={() => setMenu((shown) => (shown === menu ? null : shown))}
          items={[
            { label: 'Rename', icon: <Pencil />, onSelect: () => actions.onRename(menu.file) },
            { label: 'Duplicate', icon: <Copy />, onSelect: () => actions.onDuplicate(menu.file) },
            {
              label: 'Show in folder',
              icon: <FolderOpen />,
              onSelect: () => actions.onShowInFolder(menu.file),
            },
            { label: 'Delete', icon: <Trash2 />, onSelect: () => actions.onDelete(menu.file) },
          ]}
        />
      )}
    </nav>
  );
}
