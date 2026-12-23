/**
 * Creates a new file in a project: how an AI assistant adds, for example, a chapter.
 *
 * It never replaces a file that exists; changing one is the job of replaceText.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { isTextFile, ProjectFileError, resolveNewFile } from './projectFiles.ts';

/**
 * Creates a file and the folders it needs.
 *
 * @param file Path relative to the project folder.
 * @returns The path with "/" on every system.
 */
export async function createFile(root: string, file: string, text: string): Promise<string> {
  const { target, name } = await resolveNewFile(root, file);
  if (!isTextFile(target)) {
    throw new ProjectFileError(`${file} is not a LaTeX file. Use .tex, .bib, .sty or .cls.`);
  }
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    // "wx" fails if the file exists, even if it was created a moment ago.
    await fs.writeFile(target, text.replaceAll('\r\n', '\n'), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ProjectFileError(`${name} already exists. Nothing was changed.`);
    }
    throw error;
  }
  return name;
}
