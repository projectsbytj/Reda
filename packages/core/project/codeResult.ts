/**
 * The answer to a request for a file with program code. The interface uses it too, so this file
 * must not import anything from Node.js.
 */

/** A file that was made ready for a document. */
export interface AddedCode {
  /** The path to write in the document. */
  path: string;
  /** True if the file came from outside the project, so the PDF uses a copy of it. */
  isCopy: boolean;
  /** True if the copy was changed to UTF-8, because LaTeX cannot read the original. */
  isConverted: boolean;
  /** True if LaTeX cannot read the special letters of a file that stays where it is. */
  isUnreadable: boolean;
  /** See hasWideCharacters in codeListing.ts. */
  hasWideCharacters: boolean;
  lineCount: number;
}

/** Shows only so many lines of a file on a card. */
export const SHOWN_LINES = 12;

export type CodeResult =
  | {
      status: 'found';
      /** The file, relative to the project folder. */
      file: string;
      /** The lines that were asked for, at most SHOWN_LINES of them. */
      lines: string[];
      /** How many lines the whole file has. */
      lineCount: number;
    }
  /** Outside: not in the project folder. Unsupported: too large, or no text. */
  | { status: 'missing' | 'outside' | 'unsupported' };
