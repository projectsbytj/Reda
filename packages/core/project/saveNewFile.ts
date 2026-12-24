/** Saves a new file for a document, with a name that LaTeX and every system can use. */

import fs from 'node:fs/promises';
import path from 'node:path';
import { isInside, ProjectFileError } from './projectFiles.ts';
import { mainDocumentOf } from './rootDocument.ts';

/** Names that Windows keeps for devices; a file cannot have them, with any ending. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * Turns a file name into one without spaces and special letters, which LaTeX and other
 * computers can have trouble with. Returns null if the name says nothing.
 */
function cleanName(name: string): string | null {
  const clean = name
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  // Every screenshot arrives as "image.png".
  return clean === '' || clean === 'image' || RESERVED.test(clean) ? null : clean;
}

export interface NewFile {
  /** Name of the folder next to the main document. */
  folder: string;
  /** Original name, if it had one. */
  name: string;
  /** Used with a number when the original name says nothing. */
  otherName: string;
  /** Without the dot. */
  ending: string;
  bytes: Uint8Array;
}

/**
 * Saves a file in a folder next to the main document. It never replaces a file.
 *
 * @param root Project folder.
 * @param file The LaTeX file that will use it, relative to the project folder.
 * @returns The path to write in the document. LaTeX starts at the folder of the main
 *   document, also for a file that is included from another folder.
 */
export async function saveNewFile(root: string, file: string, added: NewFile): Promise<string> {
  const realRoot = await fs.realpath(root);
  const main = await mainDocumentOf(realRoot, file);
  const folder = path.join(path.dirname(main), added.folder);
  await fs.mkdir(folder, { recursive: true });
  // The folder can be a link to a place outside the project.
  if (!isInside(realRoot, await fs.realpath(folder))) {
    throw new ProjectFileError(`The folder ${added.folder} is outside the project folder.`);
  }

  // Also different from names with another ending, because the label comes from the name.
  const taken = new Set(
    (await fs.readdir(folder)).map((entry) => path.parse(entry).name.toLowerCase()),
  );
  const base = cleanName(added.name);
  for (let number = 1; ; number++) {
    const candidate =
      base === null ? `${added.otherName}-${number}` : number === 1 ? base : `${base}-${number}`;
    if (taken.has(candidate)) continue;
    const fileName = `${candidate}.${added.ending}`;
    try {
      // "wx" fails if the file exists, even if it was created a moment ago.
      await fs.writeFile(path.join(folder, fileName), added.bytes, { flag: 'wx' });
      return `${added.folder}/${fileName}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}
