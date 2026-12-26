/** What the user should know after a file with program code was added to the project. */

import type { AddedCode } from '@reda/core/browser';

/** A document has about so many lines of code on a page. It was measured; see docs/FINDINGS.md. */
const LINES_PER_PAGE = 50;
/** More lines than this fill so many pages that it is probably not wanted. */
const MANY_LINES = 1000;

/**
 * Describes what happened to the file, in short sentences. Empty if there is nothing to know.
 *
 * @param name The name of the original file.
 */
export function describeAddedCode(name: string, added: AddedCode): string[] {
  const { path, isCopy, isConverted, isUnreadable, lineCount } = added;
  const sentences: string[] = [];
  if (isCopy) {
    sentences.push(
      `${name} was copied to ${path}. The PDF uses this copy, so edit that one from now on.`,
    );
  }
  if (isConverted) {
    sentences.push('The copy is saved as UTF-8, so that letters such as é and µ are in the PDF.');
  }
  if (isUnreadable) {
    sentences.push(
      `${path} is not saved as UTF-8, so letters such as é and µ are missing in the PDF. Save it as UTF-8 in the program where you write it.`,
    );
  }
  if (lineCount > MANY_LINES) {
    const pages = Math.round(lineCount / LINES_PER_PAGE);
    sentences.push(
      `It has ${lineCount} lines, which is about ${pages} pages. Click the code in the visual view to show only some lines.`,
    );
  }
  return sentences;
}
