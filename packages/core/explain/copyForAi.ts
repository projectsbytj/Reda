/**
 * Writes the text for the "Copy for AI" button: everything needed to help with an
 * error that Reda has no explanation for.
 */

import type { Diagnostic } from '../diagnostics/diagnostic.ts';

/** Lines of the document to include above and below the error. */
const CONTEXT_LINES = 5;

/**
 * Builds a question that can be pasted into any AI assistant.
 *
 * @param diagnostic The problem to ask about.
 * @param fileName Name to show. Not the full path, which can contain the user's name.
 * @param source Text of the file, or null if it is not available.
 */
export function formatForAi(
  diagnostic: Diagnostic,
  fileName: string,
  source: string | null,
): string {
  const place = diagnostic.line === null ? fileName : `${fileName}, line ${diagnostic.line}`;
  const parts = [
    'My LaTeX document does not compile (engine: Tectonic/XeTeX). Please explain this error in plain language and show me how to fix it.',
    `Where: ${place}`,
    `Log:\n\`\`\`text\n${diagnostic.raw}\n\`\`\``,
  ];

  if (source !== null && diagnostic.line !== null) {
    const excerpt = sourceExcerpt(source, diagnostic.line, CONTEXT_LINES);
    parts.push(`The lines around it:\n\`\`\`latex\n${excerpt}\n\`\`\``);
  }
  return parts.join('\n\n');
}

/** Returns numbered lines around a line, which is marked with ">". */
export function sourceExcerpt(source: string, line: number, context: number): string {
  const first = Math.max(1, line - context);
  return source
    .split(/\r?\n/)
    .slice(first - 1, line + context)
    .map((text, index) => {
      const number = first + index;
      return `${number === line ? '>' : ' '} ${number}: ${text}`;
    })
    .join('\n');
}
