/**
 * Finds problems with the files of program code that a document prints.
 *
 * LaTeX says nothing about most of them: characters are at the wrong place or missing in the
 * PDF, and the log names a line of the code file that is wrong. So Reda looks into the files.
 */

import type { Diagnostic } from '../diagnostics/diagnostic.ts';
import { hasWideCharacters, prepareListings, printsWideCharacters } from '../latex/codeListing.ts';
import { findCommands, preambleOf } from '../latex/commands.ts';
import type { SourceFile } from './fixes.ts';
import { editOf, fixOf, lineAt } from './fixes.ts';

/** A file with program code, and the command that prints it. */
export interface ListedCode {
  /** Full path of the LaTeX file with the command, and its line. */
  file: string;
  line: number;
  /** The command, such as "lstinputlisting". */
  command: string;
  /** The path as the document writes it. */
  path: string;
  /** The contents; empty if they are not UTF-8, because LaTeX does not see them then. */
  text: string;
  isUtf8: boolean;
}

/** Lists the problems that LaTeX does not mention. */
export function explainListedCode(
  sources: readonly SourceFile[],
  listed: readonly ListedCode[],
): Diagnostic[] {
  return [...explainEncoding(listed), ...explainOrder(sources, listed)];
}

/** Tells about files whose special letters LaTeX cannot read. */
function explainEncoding(listed: readonly ListedCode[]): Diagnostic[] {
  const seen = new Set<string>();
  return listed.flatMap(({ file, line, path, isUtf8 }) => {
    if (isUtf8 || seen.has(path)) return [];
    seen.add(path);
    return [
      {
        file,
        line,
        severity: 'warning' as const,
        raw: `${path} is not saved as UTF-8.`,
        title: `Letters are missing in the code of \`${path}\``,
        explanation:
          'The file is not saved as UTF-8, so LaTeX cannot read letters such as é, ° and µ in it. Save it as UTF-8 in the program where you write it.',
      },
    ];
  });
}

/** Tells that listings prints some characters too early; see wideCharacters in codeListing.ts. */
function explainOrder(sources: readonly SourceFile[], listed: readonly ListedCode[]): Diagnostic[] {
  if (sources.some(({ text }) => printsWideCharacters(text))) return [];
  const wide = listed.filter(
    ({ command, text }) => command === 'lstinputlisting' && hasWideCharacters(text),
  );
  const [first] = wide;
  if (!first) return [];
  const paths = [...new Set(wide.map(({ path }) => path))];
  const others = paths.length > 1 ? ` The same goes for ${paths.length - 1} more.` : '';
  const problem = {
    severity: 'warning' as const,
    raw: `The package listings only knows 256 characters. ${paths.join(', ')} has others.`,
    title: `Some characters of \`${first.path}\` are at the wrong place in the PDF`,
    explanation: `The package \`listings\` cannot print characters such as Ω, σ and – without help.${others}`,
  };

  const main = sources[0];
  const preamble = main && preambleOf(main.text);
  const load =
    preamble &&
    findCommands(main.text, /^usepackage$/, preamble).findLast(({ args }) =>
      /(?:^|,)\s*listings\s*(?:,|$)/.test(main.text.slice(args[0]?.from, args[0]?.to)),
    );
  const change =
    load && prepareListings(main.text.slice(0, preamble.to), { needsWide: true, hasCode: true });
  if (!change || change.from < load.from)
    return [{ ...problem, file: first.file, line: first.line }];
  const part = { from: load.from, to: Math.max(load.to, change.to) };
  const fix = fixOf('Add the settings for them', [editOf(main.text, part, [change])]);
  return [{ ...problem, file: main.file, line: lineAt(main.text, load.from), ...(fix && { fix }) }];
}
