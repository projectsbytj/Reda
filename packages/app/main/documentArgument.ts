/**
 * Finds the document in the words a program was started with.
 *
 * When the user double-clicks a .tex file, the system starts Reda with the file's path.
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * Returns the full path of the first .tex file, or null if there is none.
 *
 * @param args What came after the name of the program.
 * @param folder The folder it was started from, for paths that are not complete.
 */
export function documentArgument(args: readonly string[], folder: string): string | null {
  for (const arg of args) {
    if (arg.startsWith('-') || path.extname(arg).toLowerCase() !== '.tex') continue;
    const file = path.resolve(folder, arg);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return null;
}
