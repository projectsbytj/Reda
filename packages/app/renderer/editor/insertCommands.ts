/**
 * Everything that can be inserted, for the menu above the editor and for the list that
 * appears after typing "/" on an empty line.
 */

export type InsertKind =
  | 'figure'
  | 'beside'
  | 'table'
  | 'data'
  | 'equation'
  | 'reference'
  | 'citation'
  | 'value'
  | 'quantity'
  | 'footnote'
  | 'note'
  | 'contents'
  | 'symbols'
  | 'page-break'
  | 'code'
  | 'listing'
  | 'section'
  | 'subsection'
  | 'bullets'
  | 'numbers';

export interface InsertCommand {
  kind: InsertKind;
  label: string;
  hint: string;
  /** Other words that people search for. */
  words: string;
  /** False for what already has a button above the editor. */
  isInMenu: boolean;
}

const command = (
  kind: InsertKind,
  label: string,
  hint: string,
  words: string,
  isInMenu = true,
): InsertCommand => ({ kind, label, hint, words, isInMenu });

export const INSERT_COMMANDS: readonly InsertCommand[] = [
  command('figure', 'Figure', 'An image with a caption', 'image picture photo graphic'),
  command(
    'beside',
    'Side by side',
    'Another image beside the selected one',
    'image picture photo figure subfigure beside next to parts two three',
  ),
  command('table', 'Table', 'Three rows and columns to start with', 'grid cells tabular'),
  command('data', 'Data', 'A table or a plot from a .csv file', 'plot graph chart csv table excel'),
  command('equation', 'Equation', 'Centered on its own line', 'formula math'),
  command('reference', 'Reference', 'To a figure, table, equation or section', 'link label cross'),
  command('citation', 'Citation', 'A source from the list of references', 'cite source doi'),
  command(
    'value',
    'Value',
    'A number that you can change in one place',
    'number result unit variable',
  ),
  command(
    'quantity',
    'Quantity with unit',
    'A number such as 5 N m, with the right spaces',
    'number unit si siunitx measure percent degree metre newton',
  ),
  command('footnote', 'Footnote', 'A note at the bottom of the page', 'note'),
  command(
    'note',
    'Note',
    'A comment on the selected words, never in the PDF',
    'comment remark annotate annotation review todo reader margin',
  ),
  command('contents', 'Table of contents', 'All headings with their pages', 'toc overview'),
  command(
    'symbols',
    'Symbol list',
    'The symbols of the equations with their meanings',
    'nomenclature notation variables units formula greek list of symbols',
  ),
  command('page-break', 'Page break', 'The text goes on at the top of a page', 'new page'),
  command(
    'listing',
    'Program code',
    'A file such as .m, .py or .ino, with a caption',
    'code file script source listing matlab python arduino appendix',
  ),
  command('code', 'Code', 'Text that is printed exactly as it is', 'verbatim program listing'),
  command('section', 'Section', 'A heading', 'heading title', false),
  command('subsection', 'Subsection', 'A smaller heading', 'heading title', false),
  command('bullets', 'Bullet list', 'A list with points', 'points items itemize', false),
  command('numbers', 'Numbered list', 'A list with numbers', 'items enumerate steps', false),
];

/**
 * Finds commands for the list after "/", the ones whose name starts with the search first. A note
 * is not one of them, because an empty line has no words for it.
 */
export function searchCommands(query: string): InsertCommand[] {
  const search = query.trim().toLowerCase();
  const found = INSERT_COMMANDS.filter(
    ({ kind, label, words }) =>
      kind !== 'note' && `${label} ${words}`.toLowerCase().includes(search),
  );
  const isFirst = ({ label }: InsertCommand) => label.toLowerCase().startsWith(search);
  return [...found.filter(isFirst), ...found.filter((entry) => !isFirst(entry))];
}
