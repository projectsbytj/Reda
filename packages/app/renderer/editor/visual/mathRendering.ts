/**
 * Draws equations with MathLive.
 */

import 'mathlive/static.css';
import { convertLatexToMarkup, MathfieldElement, validateLatex } from 'mathlive';
import { isSafeFormula, type Macro } from '@reda/core/browser';

// The fonts come from static.css, and Reda has no sounds. Without this, MathLive would
// look for both at an address that does not exist.
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

/** Drawing is slow compared to typing, so the results are kept. */
const cache = new Map<string, string | null>();
const MAX_CACHED = 2000;

/**
 * Draws a formula.
 *
 * @returns HTML, or null when MathLive cannot show the formula correctly.
 */
export function drawFormula(
  latex: string,
  display: boolean,
  macros: Record<string, Macro>,
): string | null {
  const key = JSON.stringify([latex, display, macros]);
  const known = cache.get(key);
  if (known !== undefined) return known;
  const html = isSafeFormula(latex) ? tryToDraw(latex, display, macros) : null;
  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(key, html);
  return html;
}

function tryToDraw(latex: string, display: boolean, macros: Record<string, Macro>): string | null {
  try {
    // An unknown command would be drawn in red, as if the document had a mistake.
    const isUnknown = validateLatex(latex, { macros }).some(({ code }) =>
      ['unknown-command', 'unknown-environment'].includes(code),
    );
    if (isUnknown) return null;
    return convertLatexToMarkup(latex, { defaultMode: display ? 'math' : 'inline-math', macros });
  } catch {
    // For example a formula with far too many levels.
    return null;
  }
}
