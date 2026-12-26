/**
 * The bar above the editor: the choice between the views, and the formatting buttons of
 * the visual view.
 *
 * It always has one row. In a narrow window the buttons first lose their texts, then the last ones
 * move into the menu "More", and at the end the list of paragraph styles gets narrower.
 */

import {
  BookOpen,
  Bold,
  Braces,
  ChartLine,
  Layers,
  ChevronDown,
  Ellipsis,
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
  Omega,
  Plus,
  Ruler,
  Scale,
  SeparatorHorizontal,
  SquareArrowOutUpRight,
  SquareSigma,
  Sigma,
  Table,
} from 'lucide-react';
import { cn } from 'cn';
import type { ReactNode } from 'react';
import type { TextContext } from '@reda/core/browser';
import type { EditorMode, FormatCommand } from '../editor/latexEditor.ts';
import { INSERT_COMMANDS, type InsertKind } from '../editor/insertCommands.ts';
import { Button } from './ui/button.tsx';
import { MenuButton, type MenuItem } from './ui/menuButton.tsx';
import { useFittingLevel } from './ui/useFittingLevel.ts';

interface EditorToolbarProps {
  mode: EditorMode;
  /** False for files that only exist as code, such as a list of references. */
  canBeVisual: boolean;
  /** Formatting at the cursor; null in the code view. */
  context: TextContext | null;
  onMode: (mode: EditorMode) => void;
  onFormat: (command: FormatCommand) => void;
  onInsert: (kind: InsertKind) => void;
  /** Names of the versions of the document; null if it has none. */
  versions: readonly string[] | null;
  /** Puts the selection in only one version, or in all of them. */
  onVersion: (name: string | null) => void;
  /** True while the panel with the document settings is open. */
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
  quantity: <Scale />,
  footnote: <NotebookPen />,
  note: <MessageSquarePlus />,
  contents: <ListTree />,
  symbols: <Omega />,
  'page-break': <SeparatorHorizontal />,
  listing: <FileCode />,
  code: <Braces />,
};

/** The buttons that move into the menu "More", the first ones first. */
const MOVED = [
  'pdf',
  'notes',
  'settings',
  'versions',
  'inline',
  'display',
  'numbers',
  'bullets',
  'note',
];
/** Before that, the buttons lose their texts: first those at the end, then all of them. */
const TEXT_LEVELS = 2;
/** The shortest version of the bar. On Windows, the borders of the smallest window make it necessary. */
const LAST_LEVEL = TEXT_LEVELS + MOVED.length + 1;
/** The size of a button without its text. */
const ONLY_ICON = 'size-6 px-0';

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
  const contents = JSON.stringify([context === null, versions, noteCount, canBeVisual]);
  const [bar, level] = useFittingLevel(LAST_LEVEL, contents);
  const isMoved = (name: string) => MOVED.indexOf(name) < level - TEXT_LEVELS;
  const hasTexts = level < TEXT_LEVELS;
  const hasAllTexts = level === 0;
  const styleWidth = hasAllTexts ? '' : hasTexts ? 'w-24' : level === LAST_LEVEL ? 'w-14' : 'w-20';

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
      className={cn(!hasTexts && ONLY_ICON, pressed && 'bg-accent')}
      // Keeps the selection and the cursor in the editor.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onFormat(command)}
    >
      {icon}
    </Button>
  );

  const versionItems: MenuItem[] =
    versions && canBeVisual
      ? [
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
        ]
      : [];
  const notesLabel = `All notes (${noteCount})`;
  const formatItem = (label: string, icon: ReactNode, command: FormatCommand): MenuItem => ({
    label,
    icon,
    onSelect: () => onFormat(command),
  });
  /** What is in the menu "More", in the order of the bar. */
  const moved: MenuItem[] = [
    ...(context && isMoved('bullets')
      ? [formatItem('Bullet list', <List />, { kind: 'list', name: 'itemize' })]
      : []),
    ...(context && isMoved('numbers')
      ? [formatItem('Numbered list', <ListOrdered />, { kind: 'list', name: 'enumerate' })]
      : []),
    ...(context && isMoved('display')
      ? [formatItem('Centered equation', <SquareSigma />, { kind: 'formula', display: true })]
      : []),
    ...(context && isMoved('inline')
      ? [formatItem('Equation in the text', <Sigma />, { kind: 'formula', display: false })]
      : []),
    ...(isMoved('note')
      ? [
          {
            label: 'Note',
            hint: 'On the selected words, Ctrl+Shift+N',
            icon: <MessageSquarePlus />,
            disabled: !canBeVisual,
            onSelect: onNote,
          },
        ]
      : []),
    ...(isMoved('versions') ? versionItems : []),
    ...(isMoved('notes')
      ? [
          {
            label: notesLabel,
            icon: <MessagesSquare />,
            disabled: !canBeVisual,
            onSelect: onNotes,
          },
        ]
      : []),
    ...(isMoved('settings')
      ? [
          {
            label: 'Document settings',
            icon: <FileSliders />,
            disabled: !canBeVisual,
            onSelect: onSettings,
          },
        ]
      : []),
    {
      label: 'Show in PDF',
      hint: "The cursor's place, Ctrl+Alt+J",
      icon: <SquareArrowOutUpRight />,
      disabled: !onShowInPdf,
      onSelect: () => onShowInPdf?.(),
    },
  ];

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Editor"
      className={`flex min-h-9 shrink-0 items-center gap-0.5 border-b px-2 py-1 ${level === LAST_LEVEL ? 'flex-wrap' : ''}`}
    >
      <div
        role="group"
        aria-label="View"
        className={cn('flex shrink-0 rounded-md border border-input', hasTexts && 'mr-1')}
      >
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
            className={`h-6 shrink-0 rounded-md border border-input bg-background px-1 text-xs ${styleWidth}`}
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
          {!isMoved('bullets') &&
            formatButton(
              'Bullet list',
              'Bullet list',
              <List />,
              { kind: 'list', name: 'itemize' },
              context.list === 'itemize',
            )}
          {!isMoved('numbers') &&
            formatButton(
              'Numbered list',
              'Numbered list',
              <ListOrdered />,
              { kind: 'list', name: 'enumerate' },
              context.list === 'enumerate',
            )}
          {!isMoved('display') &&
            formatButton('Centered equation', 'Centered equation (Ctrl+Shift+M)', <SquareSigma />, {
              kind: 'formula',
              display: true,
            })}
          {!isMoved('inline') &&
            formatButton('Equation in the text', 'Equation in the text (Ctrl+Shift+E)', <Sigma />, {
              kind: 'formula',
              display: false,
            })}
        </>
      )}
      <MenuButton
        title="Insert"
        className={hasTexts ? 'h-6' : ONLY_ICON}
        disabled={!canBeVisual}
        items={INSERT_COMMANDS.filter(({ isInMenu }) => isInMenu).map(({ kind, label, hint }) => ({
          label,
          hint,
          icon: INSERT_ICONS[kind],
          onSelect: () => onInsert(kind),
        }))}
      >
        <Plus /> {hasTexts && 'Insert'}
        {hasTexts && <ChevronDown />}
      </MenuButton>
      {!isMoved('note') && (
        <Button
          variant="ghost"
          size="sm"
          className={hasTexts ? 'h-6' : ONLY_ICON}
          title="Write a note on the selected words (Ctrl+Shift+N). It is never in the PDF."
          aria-label="Note"
          disabled={!canBeVisual}
          // Keeps the selection in the editor, and the open cell of a table.
          data-keeps-picked
          onMouseDown={(event) => event.preventDefault()}
          onClick={onNote}
        >
          <MessageSquarePlus /> {hasTexts && 'Note'}
        </Button>
      )}
      {versionItems.length > 0 && !isMoved('versions') && (
        <MenuButton
          title="Only in one version"
          className={hasTexts ? 'h-6' : ONLY_ICON}
          items={versionItems}
        >
          <Layers /> {hasAllTexts && 'Only in'}
          {hasTexts && <ChevronDown />}
        </MenuButton>
      )}
      <div className="-mr-0.5 ml-auto" />
      {!isMoved('notes') && (
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            hasAllTexts ? 'h-6' : 'h-6 min-w-6 gap-1 px-0.5',
            showsNotes && 'bg-accent',
          )}
          title="All notes of this document"
          aria-label={notesLabel}
          aria-pressed={showsNotes}
          disabled={!canBeVisual}
          onClick={onNotes}
        >
          <MessagesSquare /> {hasAllTexts && 'Notes'}
          {noteCount > 0 && <span>{noteCount}</span>}
        </Button>
      )}
      {!isMoved('settings') && (
        <Button
          variant="ghost"
          size="sm"
          className={cn(hasAllTexts ? 'h-6' : ONLY_ICON, showsSettings && 'bg-accent')}
          title="Title, page, font size and other settings of this document"
          aria-label="Document settings"
          aria-pressed={showsSettings}
          disabled={!canBeVisual}
          onClick={onSettings}
        >
          <FileSliders /> {hasAllTexts && 'Settings'}
        </Button>
      )}
      {!isMoved('pdf') && (
        <Button
          variant="ghost"
          size="sm"
          className={hasAllTexts ? 'h-6' : ONLY_ICON}
          title="Show the cursor's place in the PDF (Ctrl+Alt+J)"
          aria-label="Show in PDF"
          disabled={!onShowInPdf}
          onClick={() => onShowInPdf?.()}
        >
          <SquareArrowOutUpRight /> {hasAllTexts && 'Show in PDF'}
        </Button>
      )}
      {isMoved('pdf') && (
        <MenuButton title="More" className={ONLY_ICON} align="right" items={moved}>
          <Ellipsis />
        </MenuButton>
      )}
    </div>
  );
}
