/**
 * The PDF preview with its toolbar, its search field, and the banner for a failed compile.
 */

import {
  ArrowLeft,
  ChevronDown,
  Download,
  FolderOpen,
  Layers,
  MessagesSquare,
  Minus,
  MoveHorizontal,
  Plus,
  Printer,
  Search,
  TriangleAlert,
} from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import type { PdfArea, Versions } from '@reda/core/browser';
import { PdfDisplay, type PdfClick, type PdfState } from '../pdf/pdfDisplay.ts';
import type { SearchResult } from '../pdf/pdfSearch.ts';
import type { ShownPdf } from '../state/useWorkspace.ts';
import { LinkDialog } from './LinkDialog.tsx';
import { PdfSearchBar } from './PdfSearchBar.tsx';
import { Button } from './ui/button.tsx';
import { MenuButton } from './ui/menuButton.tsx';

/** How much one click on + or - changes the size. */
const ZOOM_STEP = 1.2;

/** What the rest of the window can do with this panel. */
export interface PdfPaneHandle {
  openSearch: () => void;
}

interface PdfPaneProps {
  ref?: Ref<PdfPaneHandle>;
  pdf: ShownPdf | null;
  /** True when the last compile failed, so the PDF is older than the text. */
  outdated: boolean;
  /** True when it failed because it was stopped. */
  stopped: boolean;
  /** Shown while there is no PDF. */
  placeholder: string;
  /** A place to scroll to; every new object scrolls again. */
  target: PdfArea | null;
  /** Must stay the same function, because the display is created only once. */
  onDoubleClick: (click: PdfClick) => Promise<void>;
  /** Saves the PDF; with `chooseAgain` in another place than before. */
  onSave: (chooseAgain: boolean) => void;
  /** The versions of the document; null if it has none. */
  versions: Versions | null;
  onShowVersion: (name: string) => void;
  onSaveVersions: () => void;
  /** How many notes the document has. */
  noteCount: number;
  /** Saves a PDF with the notes in its margin. */
  onSaveNotes: () => void;
  onPrint: () => void;
  onShowSaved: () => void;
  onError: (error: unknown) => void;
}

/** Shows the newest PDF. */
export function PdfPane({
  ref,
  pdf,
  outdated,
  stopped,
  placeholder,
  target,
  onDoubleClick,
  onSave,
  versions,
  onShowVersion,
  onSaveVersions,
  noteCount,
  onSaveNotes,
  onPrint,
  onShowSaved,
  onError,
}: PdfPaneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const display = useRef<PdfDisplay | null>(null);
  const shownRoot = useRef<string | null>(null);
  const [state, setState] = useState<PdfState | null>(null);
  /** Name of the file that "Save PDF" updates; read when the menu opens. */
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const [showsSearch, setShowsSearch] = useState(false);
  /** What is searched; it stays when the field closes, for the next time. */
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  /** The web address that waits for an answer. */
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    if (!scroller.current) return;
    const created = new PdfDisplay(scroller.current, {
      onState: setState,
      onDoubleClick: (click) => void onDoubleClick(click),
      onSearch: setResult,
      onWebLink: setAddress,
    });
    display.current = created;
    return () => {
      created.destroy();
      display.current = null;
      shownRoot.current = null;
    };
  }, [onDoubleClick]);

  useEffect(() => {
    if (target) display.current?.highlight(target);
  }, [target]);

  useEffect(() => {
    if (!pdf) {
      display.current?.clear();
      shownRoot.current = null;
      return;
    }
    const sameDocument = shownRoot.current === pdf.rootFile;
    shownRoot.current = pdf.rootFile;
    // pdf.js takes over the data it gets, so it receives a copy.
    display.current?.show(pdf.data.slice(), sameDocument).then(
      () => setError(null),
      (reason: unknown) => setError(`The PDF could not be shown: ${String(reason)}`),
    );
  }, [pdf]);

  const zoomBy = (factor: number) => {
    if (state) void display.current?.setZoom(state.scale * factor);
  };

  const openSearch = () => {
    if (!pdf) return;
    if (showsSearch) {
      searchField.current?.focus();
      searchField.current?.select();
      return;
    }
    setShowsSearch(true);
    display.current?.find(query);
  };
  const closeSearch = () => {
    setShowsSearch(false);
    display.current?.closeSearch();
    scroller.current?.focus({ preventScroll: true });
  };
  useImperativeHandle(ref, () => ({ openSearch }));

  /** The shortcuts that work while the focus is anywhere in this panel. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!pdf || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const isField = event.target instanceof HTMLInputElement;
    const isControl = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
    const key = event.key.toLowerCase();
    if (isControl && key === 'f') openSearch();
    else if (isControl && key === 'a' && !isField) display.current?.selectPage();
    else if (event.altKey && !event.ctrlKey && key === 'arrowleft') display.current?.goBack();
    else if (key === 'escape' && showsSearch) closeSearch();
    else return;
    event.preventDefault();
  };

  return (
    <section
      aria-label="PDF preview"
      onKeyDown={onKeyDown}
      className="flex h-full flex-col bg-pdf-desk"
    >
      {pdf && state && (
        <div className="flex h-9 shrink-0 items-center gap-1 border-b bg-background px-2">
          <div className="flex">
            <Button
              variant="outline"
              size="sm"
              className="h-6 rounded-r-none px-2"
              title="Save the PDF (Ctrl+Shift+S)"
              onClick={() => onSave(false)}
            >
              <Download /> Save PDF
            </Button>
            <MenuButton
              title="More for this PDF"
              variant="outline"
              className="h-6 rounded-l-none border-l-0 px-1"
              onOpen={() => {
                window.reda.savedPdf(pdf.rootFile).then(setSaved, () => setSaved(null));
              }}
              items={[
                { label: 'Print', hint: 'Ctrl+P', icon: <Printer />, onSelect: onPrint },
                {
                  label: 'Save in another place',
                  icon: <Download />,
                  onSelect: () => onSave(true),
                },
                ...(versions
                  ? [
                      {
                        label: 'Save every version',
                        hint: versions.names.join(', '),
                        icon: <Layers />,
                        onSelect: onSaveVersions,
                      },
                    ]
                  : []),
                {
                  label: 'Save PDF with notes',
                  hint: noteCount === 0 ? 'There are no notes' : 'In the margin, for a reader',
                  icon: <MessagesSquare />,
                  disabled: noteCount === 0,
                  onSelect: onSaveNotes,
                },
                {
                  label: 'Show in folder',
                  hint: saved ?? 'Not saved yet',
                  icon: <FolderOpen />,
                  disabled: saved === null,
                  onSelect: onShowSaved,
                },
              ]}
            >
              <ChevronDown />
            </MenuButton>
          </div>
          {versions && (
            <select
              aria-label="Version"
              title="The version of the document to show"
              value={versions.current}
              onChange={({ target }) => onShowVersion(target.value)}
              className="h-6 max-w-32 min-w-0 rounded-md border border-input bg-background px-1 text-xs"
            >
              {versions.names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
          <span className="mr-auto pl-1 text-xs text-muted-foreground tabular-nums">
            Page {state.page} of {state.pageCount}
          </span>
          <Button
            variant="ghost"
            size="icon"
            title="Find in the PDF (Ctrl+F)"
            aria-pressed={showsSearch}
            onClick={showsSearch ? closeSearch : openSearch}
          >
            <Search />
          </Button>
          <Button variant="ghost" size="icon" title="Smaller" onClick={() => zoomBy(1 / ZOOM_STEP)}>
            <Minus />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums">
            {Math.round(state.scale * 100)}%
          </span>
          <Button variant="ghost" size="icon" title="Larger" onClick={() => zoomBy(ZOOM_STEP)}>
            <Plus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="Fit width"
            onClick={() => void display.current?.setZoom('fit-width')}
          >
            <MoveHorizontal />
          </Button>
        </div>
      )}
      {pdf && outdated && (
        <p
          role="status"
          className="flex shrink-0 items-center gap-2 bg-banner px-3 py-1.5 text-banner-foreground"
        >
          <TriangleAlert className="size-4 shrink-0" />
          {stopped ? 'Stopped' : 'Errors'} - showing last good version
        </p>
      )}
      {error && <p className="p-3 text-destructive">{error}</p>}
      {!pdf && <p className="m-auto p-6 text-center text-muted-foreground">{placeholder}</p>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {pdf && showsSearch && (
          <PdfSearchBar
            ref={searchField}
            query={query}
            result={result}
            onQuery={(typed) => {
              setQuery(typed);
              display.current?.find(typed);
            }}
            onStep={(direction) => display.current?.stepResult(direction)}
            onClose={closeSearch}
          />
        )}
        {/* Always present, because the display is created once and then reused. The stable
            gutter keeps the width the same with and without a scrollbar. */}
        <div
          ref={scroller}
          role="group"
          aria-label="Pages of the PDF"
          tabIndex={pdf ? 0 : -1}
          className={
            pdf
              ? 'min-h-0 flex-1 overflow-auto outline-none [scrollbar-gutter:stable]'
              : 'h-0 overflow-hidden'
          }
        />
        {pdf && state?.canGoBack && (
          <Button
            variant="outline"
            size="sm"
            title="Back to where you were (Alt+Left)"
            className="absolute bottom-3 left-3 shadow-md"
            onClick={() => display.current?.goBack()}
          >
            <ArrowLeft /> Back
          </Button>
        )}
      </div>
      {address && (
        <LinkDialog
          address={address}
          onOpen={() => window.reda.openWebLink(address).catch(onError)}
          onClose={() => {
            setAddress(null);
            scroller.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </section>
  );
}
