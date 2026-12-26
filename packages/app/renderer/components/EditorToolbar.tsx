/**
 * The bar above the editor: the choice between the views, and the formatting buttons of
 * the visual view.
 */

import {
  BookOpen,
  Bold,
  Braces,
  ChartLine,
  Layers,
  ChevronDown,
  Italic,
  FileCode,
  FileSliders,
  Image,
  Images,
  Link,
  List,
  ListOrdered,
  ListTree,
  MessageSquarePlus,
  MessagesSquare,
  NotebookPen,
  Plus,
  Ruler,
  SeparatorHorizontal,
  SquareArrowOutUpRight,
  SquareSigma,
  Sigma,
  Table,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { TextContext } from '@reda/core/browser';
import type { EditorMode, FormatCommand } from '../editor/latexEditor.ts';
import { INSERT_COMMANDS, type InsertKind } from '../editor/insertCommands.ts';
import { Button } from './ui/button.tsx';
import { MenuButton } from './ui/menuButton.tsx';

interface EditorToolbarProps {
  mode: EditorMode;
  /** False for files that only exist as code, such as a list of references. */
  canBeVisual: boolean;
  /** Formatting at the cursor; null in the code view. */
  context: TextContext | null;
  onMode: (mode: EditorMode) => void;
  onFormat: (command: FormatCommand) => void;
  onInsert: (kind: InsertKind) => void;
  /** True while the panel with the document settings is open. */
  /** Names of the versions of the document; null if it has none. */
  versions: readonly string[] | null;
  /** Puts the selection in only one version, or in all of them. */
  onVersion: (name: string | null) => void;
  showsSettings: boolean;
  onSettings: () => void;
  /** Writes a note on the selected words. */
  onNote: () => void;
  /** How many notes the document has. */
  noteCount: number;
  showsNotes: boolean;
  onNotes: () => void;
  /** Shows the cursor's place in the PDF; null while there is no PDF. */
  onShowInPdf: (() => void) | null;
}

const PARAGRAPH_STYLES = ['Section', 'Subsection', 'Subsubsection'];

const INSERT_ICONS: Partial<Record<InsertKind, ReactNode>> = {
  figure: <Image />,
  beside: <Images />,
  table: <Table />,
  data: <ChartLine />,
  equation: <Sigma />,
  reference: <Link />,
  citation: <BookOpen />,
  value: <Ruler />,
  footnote: <NotebookPen />,
  note: <MessageSquarePlus />,
  contents: <ListTree />,
  'page-break': <SeparatorHorizontal />,
  listing: <FileCode />,
  code: <Braces />,
};

/** Draws the bar. */
export function EditorToolbar({
  mode,
  canBeVisual,
  context,
  onMode,
  onFormat,
  onInsert,
  versions,
  onVersion,
  showsSettings,
  onSettings,
  onNote,
  noteCount,
  showsNotes,
  onNotes,
  onShowInPdf,
}: EditorToolbarProps) {
  const formatButton = (
    label: string,
    title: string,
    icon: ReactNode,
    command: FormatCommand,
    pressed?: boolean,
  ) => (
    <Button
      variant="ghost"
      size="icon"
      title={title}
      aria-label={label}
      aria-pressed={pressed}
      className={pressed ? 'bg-accent' : ''}
      // Keeps the selection and the cursor in the editor.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onFormat(command)}
    >
      {icon}
    </Button>
  );

  return (
    <div
      role="toolbar"
      aria-label="Editor"
      className="@container flex min-h-9 shrink-0 flex-wrap items-center gap-0.5 border-b px-2 py-1"
    >
      <div role="group" aria-label="View" className="mr-1 flex rounded-md border border-input">
        {(['visual', 'code'] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={mode === choice}
            disabled={choice === 'visual' && !canBeVisual}
            title={
              choice === 'visual' && !canBeVisual
                ? 'Only .tex files have a visual view'
                : 'Switch between the views (Ctrl+Alt+V)'
            }
            onClick={() => onMode(choice)}
            className="h-6 px-2.5 text-xs font-medium outline-none first:rounded-l-md last:rounded-r-md focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {choice === 'visual' ? 'Visual' : 'Code'}
          </button>
        ))}
      </div>
      {context && (
        <>
          <select
            aria-label="Paragraph style"
            value={context.heading ?? 'text'}
            onChange={({ target }) =>
              onFormat({
                kind: 'heading',
                level: target.value === 'text' ? null : Number(target.value),
              })
            }
            className="h-6 w-24 rounded-md border border-input bg-background px-1 text-xs @xl:w-auto"
          >
            <option value="text">Text</option>
            {PARAGRAPH_STYLES.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
            {context.heading !== null &&
              (context.heading < 1 || context.heading > PARAGRAPH_STYLES.length) && (
                <option value={context.heading}>Other heading</option>
              )}
          </select>
          {formatButton(
            'Bold',
            'Bold (Ctrl+B)',
            <Bold />,
            { kind: 'style', style: 'bold' },
            context.styles.includes('bold'),
          )}
          {formatButton(
            'Italic',
            'Italic (Ctrl+I)',
            <Italic />,
            { kind: 'style', style: 'italic' },
            context.styles.includes('italic'),
          )}
          {formatButton(
            'Bullet list',
            'Bullet list',
            <List />,
            { kind: 'list', name: 'itemize' },
            context.list === 'itemize',
          )}
          {formatButton(
            'Numbered list',
            'Numbered list',
            <ListOrdered />,
            { kind: 'list', name: 'enumerate' },
            context.list === 'enumerate',
          )}
          {formatButton('Centered equation', 'Centered equation (Ctrl+Shift+M)', <SquareSigma />, {
            kind: 'formula',
            display: true,
          })}
          {formatButton('Equation in the text', 'Equation in the text (Ctrl+Shift+E)', <Sigma />, {
            kind: 'formula',
            display: false,
          })}
        </>
      )}
      <MenuButton
        title="Insert"
        className="h-6"
        disabled={!canBeVisual}
        items={INSERT_COMMANDS.filter(({ isInMenu }) => isInMenu).map(({ kind, label, hint }) => ({
          label,
          hint,
          icon: INSERT_ICONS[kind],
          onSelect: () => onInsert(kind),
        }))}
      >
        <Plus /> <span className="hidden @xl:inline">Insert</span>
        <ChevronDown className="hidden @xl:block" />
      </MenuButton>
      <Button
        variant="ghost"
        size="sm"
        className="h-6"
        title="Write a note on the selected words (Ctrl+Shift+N). It is never in the PDF."
        aria-label="Note"
        disabled={!canBeVisual}
        // Keeps the selection in the editor, and the open cell of a table.
        data-keeps-picked
        onMouseDown={(event) => event.preventDefault()}
        onClick={onNote}
      >
        <MessageSquarePlus /> <span className="hidden @xl:inline">Note</span>
      </Button>
      {versions && canBeVisual && (
        <MenuButton
          title="Only in one version"
          className="h-6"
          items={[
            ...versions.map((name) => ({
              label: `Only in ${name}`,
              icon: <Layers />,
              onSelect: () => onVersion(name),
            })),
            {
              label: 'In all versions',
              hint: 'For text that is in only one',
              icon: <Layers />,
              onSelect: () => onVersion(null),
            },
          ]}
        >
          <Layers /> <span className="hidden @2xl:inline">Only in</span>
          <ChevronDown className="hidden @xl:block" />
        </MenuButton>
      )}
      <Button
        variant="ghost"
        size="sm"
        className={`ml-auto h-6 ${showsNotes ? 'bg-accent' : ''}`}
        title="All notes of this document"
        aria-label={`All notes (${noteCount})`}
        aria-pressed={showsNotes}
        disabled={!canBeVisual}
        onClick={onNotes}
      >
        <MessagesSquare /> <span className="hidden @2xl:inline">Notes</span>
        {noteCount > 0 && <span>{noteCount}</span>}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={`h-6 ${showsSettings ? 'bg-accent' : ''}`}
        title="Title, page, font size and other settings of this document"
        aria-label="Document settings"
        aria-pressed={showsSettings}
        disabled={!canBeVisual}
        onClick={onSettings}
      >
        <FileSliders /> <span className="hidden @2xl:inline">Settings</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-6"
        title="Show the cursor's place in the PDF (Ctrl+Alt+J)"
        aria-label="Show in PDF"
        disabled={!onShowInPdf}
        onClick={() => onShowInPdf?.()}
      >
        <SquareArrowOutUpRight /> <span className="hidden @2xl:inline">Show in PDF</span>
      </Button>
    </div>
  );
}
