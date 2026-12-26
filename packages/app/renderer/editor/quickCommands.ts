/**
 * Everything in the command box (Ctrl+K): what a user may want to do, in everyday words, how
 * to do it by hand, and what Enter does.
 */

import { INSERT_COMMANDS, type InsertKind } from './insertCommands.ts';
import type { FormatCommand } from './latexEditor.ts';

/** What can be done with the open file. */
export type FileCommand =
  'new-chapter' | 'rename-file' | 'duplicate-file' | 'show-file' | 'delete-file';

/** What Reda itself can do, apart from changing the text. */
export type AppAction =
  | 'compile'
  | 'stop-compile'
  | 'save-pdf'
  | 'print'
  | 'new'
  | 'open-folder'
  | 'history'
  | 'check'
  | 'settings'
  | 'second-copy'
  | 'open-copy'
  | 'document-settings'
  | 'switch-view'
  | 'show-in-pdf'
  | 'find'
  | 'find-in-files'
  | FileCommand
  | 'find-in-pdf'
  | 'notes'
  | 'offer-quantities'
  | 'save-notes-pdf';

export type QuickAction =
  | { kind: 'insert'; insert: InsertKind }
  | { kind: 'format'; format: FormatCommand }
  | { kind: 'app'; app: AppAction };

export interface QuickCommand {
  label: string;
  /** How to do it without this box. */
  how: string;
  /** The LaTeX code for it, if there is any. */
  code?: string;
  shortcut?: string;
  /** Other words that people search for. */
  words: string;
  /** What Enter does; null if the user has to do it. */
  action: QuickAction | null;
}

type Details = Pick<QuickCommand, 'code' | 'shortcut'>;

const insert = (kind: InsertKind, how: string, details: Details = {}): QuickCommand => {
  const { label, words } = INSERT_COMMANDS.find((entry) => entry.kind === kind)!;
  return { label, words, how, ...details, action: { kind: 'insert', insert: kind } };
};

const format = (
  label: string,
  words: string,
  how: string,
  command: FormatCommand,
  details: Details = {},
): QuickCommand => ({
  label,
  words,
  how,
  ...details,
  action: { kind: 'format', format: command },
});

const app = (
  label: string,
  words: string,
  how: string,
  action: AppAction,
  shortcut?: string,
): QuickCommand => ({
  label,
  words,
  how,
  ...(shortcut && { shortcut }),
  action: { kind: 'app', app: action },
});

const byHand = (label: string, words: string, how: string, code?: string): QuickCommand => ({
  label,
  words,
  how,
  ...(code && { code }),
  action: null,
});

/** Opens an empty equation in the text, for what is typed inside one. */
const inEquation = (label: string, words: string, typed: string, code: string): QuickCommand =>
  format(
    label,
    `${words} math formula equation`,
    `In an equation, type ${typed}`,
    { kind: 'formula', display: false },
    { code },
  );

const inSettings = (label: string, words: string, name = label): QuickCommand =>
  app(label, words, `Settings above the editor, then ${name}`, 'document-settings');

/** All commands, the most common ones first. */
export const QUICK_COMMANDS: readonly QuickCommand[] = [
  format(
    'New paragraph',
    'text enter blank empty line start begin',
    'Press Enter in the text. In the code view, leave an empty line',
    { kind: 'paragraph' },
    { code: 'First paragraph.\n\nSecond paragraph.' },
  ),
  insert('section', 'Choose Section in the list above the editor', { code: '\\section{Heading}' }),
  insert('subsection', 'Choose Subsection in the list above the editor', {
    code: '\\subsection{Heading}',
  }),
  format(
    'Subsubsection',
    'heading title small',
    'Choose Subsubsection in the list above the editor',
    { kind: 'heading', level: 3 },
    { code: '\\subsubsection{Heading}' },
  ),
  format('Normal text', 'remove heading plain', 'Choose Text in the list above the editor', {
    kind: 'heading',
    level: null,
  }),
  format(
    'Bold',
    'thick strong text font',
    'Select the text, then the B button',
    { kind: 'style', style: 'bold' },
    { code: '\\textbf{words}', shortcut: 'Ctrl+B' },
  ),
  format(
    'Italic',
    'slanted emphasis text font',
    'Select the text, then the I button',
    { kind: 'style', style: 'italic' },
    { code: '\\textit{words}', shortcut: 'Ctrl+I' },
  ),
  format(
    'Underline',
    'line under text',
    'Select the text, then use this command',
    { kind: 'style', style: 'underline' },
    { code: '\\underline{words}' },
  ),
  insert('bullets', 'Use the bullet button. Enter starts the next point', {
    code: '\\begin{itemize}\n  \\item First point\n\\end{itemize}',
  }),
  insert('numbers', 'Use the button with numbers. Enter starts the next point', {
    code: '\\begin{enumerate}\n  \\item First step\n\\end{enumerate}',
  }),
  insert('figure', 'Paste or drop an image into the text, or use the Insert menu', {
    code: '\\includegraphics[width=0.8\\textwidth]{image.png}',
  }),
  insert('beside', 'Drop an image on the left or right edge of a picture, or click the picture', {
    code: '\\begin{subfigure}[t]{0.48\\linewidth}\n  \\includegraphics[width=\\linewidth]{image.png}\n  \\caption{}\n\\end{subfigure}\\hfill',
  }),
  insert('table', 'Use the Insert menu, or paste cells from Excel', {
    code: '\\begin{tabular}{ll}\n  a & b \\\\\n\\end{tabular}',
  }),
  byHand(
    'Table row or column',
    'add delete remove move cells rows columns',
    'Click the table, then use the buttons above it',
  ),
  insert('data', 'Drop a .csv file into the text, or use the Insert menu'),
  insert('equation', 'Use the button with the framed sigma', {
    code: '\\begin{equation}\n  E = mc^2\n\\end{equation}',
    shortcut: 'Ctrl+Shift+M',
  }),
  format(
    'Equation in the text',
    'inline formula math sentence symbol',
    'Use the sigma button',
    { kind: 'formula', display: false },
    { code: '\\(E = mc^2\\)', shortcut: 'Ctrl+Shift+E' },
  ),
  inEquation('Fraction', 'divide division over', '/', '\\frac{a}{b}'),
  inEquation('Superscript', 'power exponent squared raised', '^', 'x^{2}'),
  inEquation('Subscript', 'index lower', '_', 'x_{1}'),
  inEquation('Square root', 'sqrt radical', 'sqrt', '\\sqrt{x}'),
  inEquation(
    'Greek letter',
    'alpha beta pi theta sigma symbol',
    'its name, such as alpha',
    '\\alpha',
  ),
  insert('reference', 'Use the Insert menu, then choose what to refer to', {
    code: '\\ref{fig:setup}',
  }),
  insert('citation', 'Paste a DOI into the text, or use the Insert menu', {
    code: '\\cite{watson1953}',
  }),
  insert('footnote', 'Use the Insert menu', { code: '\\footnote{The note.}' }),
  insert('note', 'Select the words, then click Note above the editor', {
    code: '% Note by You on "these words"\n% | Is this right?\nThe paragraph with these words.',
    shortcut: 'Ctrl+Shift+N',
  }),
  insert('value', 'Select a number, then use the button next to it, or the Insert menu'),
  insert('quantity', 'Type it, such as 5 Nm, then press Tab. Or use the Insert menu', {
    code: '\\qty{5}{\\newton\\metre}',
  }),
  app(
    'Offer quantities while typing',
    'unit number button tab suggestion write as switch turn off on',
    'Press × beside the button to switch it off, and use this command to switch it on or off',
    'offer-quantities',
  ),
  insert('contents', 'Use the Insert menu', { code: '\\tableofcontents' }),
  insert('symbols', 'Use the Insert menu, then write the meanings in the panel', {
    code: '\\begin{longtable}{lll}\n  $E$ & Energy & J \\\\\n\\end{longtable}',
  }),
  insert('page-break', 'Use the Insert menu', { code: '\\newpage' }),
  format(
    'Line break',
    'new next line without paragraph',
    'Press Shift+Enter in the visual view',
    { kind: 'line-break' },
    { code: 'First line \\\\\nSecond line', shortcut: 'Shift+Enter' },
  ),
  insert('listing', 'Drop a file such as .m, .py or .ino into the text, or use the Insert menu', {
    code: '\\lstinputlisting[language=Matlab, caption={}]{code/script.m}',
  }),
  insert('code', 'Use the Insert menu', {
    code: '\\begin{verbatim}\nprint("Hello")\n\\end{verbatim}',
  }),
  byHand(
    'Center text',
    'centre middle align',
    'In the code view, put the text between these lines',
    '\\begin{center}\n  Text\n\\end{center}',
  ),
  byHand(
    'Special characters',
    'percent dollar ampersand hash underscore % $ & # _ symbol sign escape',
    'Just type them in the visual view. In code, put \\ before them',
    '\\% \\$ \\& \\# \\_',
  ),
  byHand(
    'Quotation marks',
    'quotes " speech',
    'Just type them in the visual view. In code, use these signs',
    "``quoted''",
  ),
  byHand(
    'Links in the PDF',
    'clickable hyperlink url web address jump hyperref',
    'In the code view, add this line above \\begin{document}',
    '\\usepackage[hidelinks]{hyperref}',
  ),
  byHand(
    'Hidden text in the code',
    'comment note hide ignore',
    'In the code view, start with %. The PDF does not show the rest of the line',
    '% Only for me',
  ),
  inSettings('Title and author', 'name date heading document', 'Title or Author'),
  inSettings('Margins', 'page border edge space width layout'),
  inSettings('Font size', 'text bigger smaller larger letters'),
  inSettings('Line spacing', 'double space distance between lines'),
  inSettings('Paper size', 'a4 us letter page format', 'Paper'),
  inSettings('Page numbers', 'numbering footer'),
  inSettings('Two columns', 'column layout', 'Columns'),
  inSettings('Citation style', 'references bibliography ieee apa', 'Citations'),
  app(
    'Compile',
    'save update refresh pdf run build',
    'Use Compile at the top',
    'compile',
    'Ctrl+S',
  ),
  app(
    'Stop compiling',
    'cancel abort end forever endless hangs stuck slow',
    'Use Stop at the bottom, which appears when a compile takes long',
    'stop-compile',
  ),
  app('Save PDF', 'export download', 'Use Save PDF above the preview', 'save-pdf', 'Ctrl+Shift+S'),
  app(
    'All notes',
    'list comments remarks open review reader',
    'Use Notes above the editor',
    'notes',
  ),
  app(
    'Save PDF with notes',
    'export comments margin reader supervisor',
    'Use the menu next to Save PDF',
    'save-notes-pdf',
  ),
  app('Print', 'paper printer', 'Use the menu next to Save PDF', 'print', 'Ctrl+P'),
  app('Find and replace', 'search word text', 'Press the shortcut in the text', 'find', 'Ctrl+F'),
  app(
    'Find in all files',
    'search replace everywhere whole project other files',
    'Press the shortcut, or use the magnifier above the list of files',
    'find-in-files',
    'Ctrl+Shift+F',
  ),
  app(
    'Find in the PDF',
    'search word text preview',
    'Click the PDF and press the shortcut',
    'find-in-pdf',
    'Ctrl+F',
  ),
  byHand(
    'Paste text from Word',
    'copy google docs libreoffice website formatted import plain',
    'Paste it in the visual view. Ctrl+Shift+V pastes only the text',
  ),
  byHand('Undo', 'back revert mistake redo', 'Press Ctrl+Z. Ctrl+Y does it again'),
  app(
    'Switch between Visual and Code',
    'view latex source mode',
    'Use the two buttons above the editor',
    'switch-view',
    'Ctrl+Alt+V',
  ),
  app(
    'Show in PDF',
    'preview jump place cursor',
    'Use Show in PDF above the editor',
    'show-in-pdf',
    'Ctrl+Alt+J',
  ),
  app(
    'Check the document',
    'hand in mistakes problems review ready submit',
    'Use Check document below the editor',
    'check',
  ),
  app(
    'Version history',
    'old older versions branch restore merge backup',
    'Use History at the top',
    'history',
    'Ctrl+Shift+H',
  ),
  app(
    'Keep a second copy',
    'backup usb drive cloud onedrive dropbox network safe disk',
    'Use the gear at the top right, then Second copy',
    'second-copy',
  ),
  app(
    'Open from a second copy',
    'backup restore recover lost usb drive cloud new computer',
    'Use the arrow beside Open folder at the top',
    'open-copy',
  ),
  app('New document', 'create file template start', 'Use New at the top', 'new', 'Ctrl+N'),
  app(
    'New chapter',
    'file part split include input section',
    'Use New chapter above the list of files',
    'new-chapter',
  ),
  app(
    'Rename this file',
    'name change file chapter',
    'Right-click the file in the list, then Rename',
    'rename-file',
  ),
  app(
    'Duplicate this file',
    'copy file chapter',
    'Right-click the file in the list, then Duplicate',
    'duplicate-file',
  ),
  app(
    'Show this file in its folder',
    'explorer file manager location disk',
    'Right-click the file in the list, then Show in folder',
    'show-file',
  ),
  app(
    'Delete this file',
    'remove trash recycle bin file chapter',
    'Right-click the file in the list, then Delete',
    'delete-file',
  ),
  app(
    'Open a folder',
    'project file load',
    'Use the folder menu at the top',
    'open-folder',
    'Ctrl+O',
  ),
  app(
    'Settings of Reda',
    'dark light mode theme colors shortcuts keyboard preferences options',
    'Use the gear at the top right',
    'settings',
    'Ctrl+comma',
  ),
];

/** Words of a question that say nothing about the thing itself. */
const FILLERS = new Set(
  (
    'a an the my some this in into on of for to at and or with is it i me you we how do does can ' +
    'could what where want need would like please add insert make create put use write new'
  ).split(' '),
);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[\s,.?!:;()]+/)
    .filter(Boolean);

/** True if one wrong, missing, extra or swapped letter makes the difference. */
function isAlmost(typed: string, word: string): boolean {
  if (typed.length < 4 || Math.abs(typed.length - word.length) > 1) return false;
  let start = 0;
  while (start < typed.length && typed[start] === word[start]) start++;
  const [a, b] = [typed.slice(start), word.slice(start)];
  return (
    a.slice(1) === b.slice(1) ||
    a.slice(1) === b ||
    a === b.slice(1) ||
    (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
  );
}

/** How well a typed word fits one of these words, from 0 to 3. */
function fit(typed: string, words: readonly string[], allowsTypos: boolean): number {
  if (words.includes(typed)) return 3;
  const isPart = (word: string) =>
    word.startsWith(typed) || (word.length >= 4 && typed.startsWith(word));
  if (words.some(isPart)) return 2;
  return allowsTypos && words.some((word) => isAlmost(typed, word)) ? 1 : 0;
}

/**
 * Finds commands for a question such as "how do I add a table", the best ones first. All
 * words must fit, except those that people add around the thing they look for. If nothing is
 * found, typos are allowed, and then words that do not fit.
 */
export function searchQuickCommands(query: string): QuickCommand[] {
  const typed = wordsOf(query);
  if (typed.length === 0) return [...QUICK_COMMANDS];
  const hasSubject = typed.some((word) => !FILLERS.has(word));

  const search = (allowsTypos: boolean, needsAll: boolean) =>
    QUICK_COMMANDS.flatMap((command) => {
      const label = wordsOf(command.label);
      const others = wordsOf(command.words);
      let score = 0;
      for (const word of typed) {
        // Words in the name count more than the others.
        const points = Math.max(
          fit(word, label, allowsTypos) * 4,
          fit(word, others, allowsTypos) * 2,
        );
        const isNeeded = !hasSubject || !FILLERS.has(word);
        if (points === 0 && isNeeded && needsAll) return [];
        score += isNeeded ? points : points / 20;
      }
      if (score < 1 && hasSubject) return [];
      // Of two names with the word, the shorter one is meant.
      return [{ command, score: score - label.length / 10 }];
    })
      .sort((a, b) => b.score - a.score)
      .map(({ command }) => command);

  for (const [allowsTypos, needsAll] of [
    [false, true],
    [true, true],
    [true, false],
  ] as const) {
    const found = search(allowsTypos, needsAll);
    if (found.length > 0) return found;
  }
  return [];
}
