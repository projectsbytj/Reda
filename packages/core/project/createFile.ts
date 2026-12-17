/**
 * Creates a new file in a project: how an AI assistant adds, for example, a chapter.
 *
 * It never replaces a file that exists; changing one is the job of replaceText.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { isInside, isTextFile, ProjectFileError } from './projectFiles.ts';

/** Characters that Windows does not allow; refusing them everywhere keeps projects portable. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"|?*\u0000-\u001f]/;

/**
 * Creates a file and the folders it needs.
 *
 * @param file Path relative to the project folder.
 * @returns The path with "/" on every system.
 */
export async function createFile(root: string, file: string, text: string): Promise<string> {
  const realRoot = await fs.realpath(root);
  const target = path.resolve(realRoot, file.replaceAll('\\', '/'));
  if (!isInside(realRoot, target)) {
    throw new ProjectFileError(`${file} is outside the project folder.`);
  }
  const name = path.relative(realRoot, target).split(path.sep).join('/');
  if (!isTextFile(target)) {
    throw new ProjectFileError(`${file} is not a LaTeX file. Use .tex, .bib, .sty or .cls.`);
  }
  if (FORBIDDEN.test(name)) {
    throw new ProjectFileError(`${file} contains a character that file names cannot have.`);
  }
  // Reda does not show these folders, so the user would never see the new file.
  if (name.split('/').some((part) => part.startsWith('.') || part === 'node_modules')) {
    throw new ProjectFileError(`${file} would be in a hidden folder, where Reda cannot show it.`);
  }

  // A folder inside the project can be a link to somewhere else. Check the part of the
  // path that exists before creating anything in it.
  let existing = path.dirname(target);
  let real: string | null;
  while ((real = await fs.realpath(existing).catch(() => null)) === null) {
    existing = path.dirname(existing);
  }
  if (real !== realRoot && !isInside(realRoot, real)) {
    throw new ProjectFileError(`${file} is outside the project folder.`);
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
