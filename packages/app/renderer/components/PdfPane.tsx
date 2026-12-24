/**
 * The PDF preview with its toolbar, and the banner for a failed compile.
 */

import {
  ChevronDown,
  Download,
  FolderOpen,
  Layers,
  Minus,
  MoveHorizontal,
  Plus,
  Printer,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PdfArea, Versions } from '@reda/core/browser';
import { PdfDisplay, type PdfClick, type PdfState } from '../pdf/pdfDisplay.ts';
import type { ShownPdf } from '../state/useWorkspace.ts';
import { Button } from './ui/button.tsx';
import { MenuButton } from './ui/menuButton.tsx';

/** How much one click on + or - changes the size. */
const ZOOM_STEP = 1.2;

interface PdfPaneProps {
  pdf: ShownPdf | null;
  /** True when the last compile failed, so the PDF is older than the text. */
  outdated: boolean;
  /** Shown while there is no PDF. */
  placeholder: string;
  /** A place to scroll to; every new object scrolls again. */
  target: PdfArea | null;
  /** Must stay the same function, because the display is created only once. */
  onDoubleClick: (click: PdfClick) => Promise<void>;
  /** Called with the number of pages, or null without a PDF. */
  onPages: (pages: number | null) => void;
  /** Saves the PDF; with `chooseAgain` in another place than before. */
  onSave: (chooseAgain: boolean) => void;
  /** The versions of the document; null if it has none. */
  versions: Versions | null;
  onShowVersion: (name: string) => void;
  onSaveVersions: () => void;
  onPrint: () => void;
  onShowSaved: () => void;
}

/** Shows the newest PDF. */
export function PdfPane({
  pdf,
  outdated,
  placeholder,
  target,
  onDoubleClick,
  onPages,
  onSave,
  versions,
  onShowVersion,
  onSaveVersions,
  onPrint,
  onShowSaved,
}: PdfPaneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const display = useRef<PdfDisplay | null>(null);
  const shownRoot = useRef<string | null>(null);
  const [state, setState] = useState<PdfState | null>(null);
  /** Name of the file that "Save PDF" updates; read when the menu opens. */
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!scroller.current) return;
    const created = new PdfDisplay(
      scroller.current,
      setState,
      (click) => void onDoubleClick(click),
    );
    display.current = created;
    return () => {
      created.destroy();
      display.current = null;
      shownRoot.current = null;
    };
  }, [onDoubleClick]);

  const pages = pdf && state ? state.pageCount : null;
  useEffect(() => onPages(pages), [onPages, pages]);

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

  return (
    <section aria-label="PDF preview" className="flex h-full flex-col bg-pdf-desk">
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
          Errors - showing last good version
        </p>
      )}
      {error && <p className="p-3 text-destructive">{error}</p>}
      {!pdf && <p className="m-auto p-6 text-center text-muted-foreground">{placeholder}</p>}
      {/* Always present, because the display is created once and then reused. The stable
          gutter keeps the width the same with and without a scrollbar. */}
      <div
        ref={scroller}
        tabIndex={0}
        className={
          pdf
            ? 'min-h-0 flex-1 overflow-auto outline-none [scrollbar-gutter:stable]'
            : 'h-0 overflow-hidden'
        }
      />
    </section>
  );
}
