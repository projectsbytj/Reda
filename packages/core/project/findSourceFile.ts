/** Finds the user's file for a name that LaTeX prints. */

import fs from 'node:fs';
import path from 'node:path';

/**
 * Returns the full path of a file that LaTeX names, or null if it is not in the user's folder.
 * Tectonic leaves out the ending .tex.
 */
export function findSourceFile(folder: string, name: string): string | null {
  for (const candidate of [name, `${name}.tex`]) {
    const file = path.resolve(folder, candidate);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return null;
}
