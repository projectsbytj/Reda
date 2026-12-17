/**
 * Writes the text for the "Copy for Claude" button: everything needed to help with an
 * error that Reda has no explanation for.
 */

import type { Diagnostic } from '../diagnostics/diagnostic.ts';

/** Lines of the document to include above and below the error. */
const CONTEXT_LINES = 5;

/**
 * Builds a question that can be pasted into Claude.
 *
 * @param diagnostic The problem to ask about.
 * @param fileName Name to show. Not the full path, which can contain the user's name.
 * @param source Text of the file, or null if it is not available.
 */
export function formatForClaude(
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
    const lines = source.split(/\r?\n/);
    const first = Math.max(1, diagnostic.line - CONTEXT_LINES);
    const excerpt = lines
      .slice(first - 1, diagnostic.line + CONTEXT_LINES)
      .map((text, index) => {
        const number = first + index;
        return `${number === diagnostic.line ? '>' : ' '} ${number}: ${text}`;
      })
      .join('\n');
    parts.push(`The lines around it:\n\`\`\`latex\n${excerpt}\n\`\`\``);
  }
  return parts.join('\n\n');
}
