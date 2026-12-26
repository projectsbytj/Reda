/** Reads the text of a file with program code, whatever program has saved it. */

/** More than this is no program that someone reads on paper. */
export const MAX_CODE_BYTES = 5_000_000;

export type CodeEncoding = 'utf-8' | 'utf-16' | 'windows-1252';

/** A file with program code as text. */
export interface CodeText {
  /** Every line ends with "\n". */
  text: string;
  encoding: CodeEncoding;
}

/**
 * Turns the contents of a file into text.
 *
 * Older versions of Matlab and many editors on Windows save in Windows-1252. LaTeX reads UTF-8,
 * and UTF-16 if the file says so at its start.
 *
 * @returns Null if the file holds no text, such as a program that was compiled.
 */
export function decodeCode(bytes: Uint8Array): CodeText | null {
  const encoding = encodingOf(bytes);
  if (!encoding) return null;
  const label = encoding === 'utf-16' && bytes[0] === 0xfe ? 'utf-16be' : encoding;
  const text = new TextDecoder(label === 'utf-16' ? 'utf-16le' : label).decode(bytes);
  return { text: text.replace(/\r\n?/g, '\n'), encoding };
}

function encodingOf(bytes: Uint8Array): CodeEncoding | null {
  const isWide =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (isWide) return 'utf-16';
  // No program text has a zero in it.
  if (bytes.includes(0)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}

/** Counts the lines as LaTeX and every editor do: the last line break starts no new one. */
export function countLines(text: string): number {
  if (text === '') return 0;
  const breaks = text.split('\n').length;
  return text.endsWith('\n') ? breaks - 1 : breaks;
}
