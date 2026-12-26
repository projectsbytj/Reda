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
  /** True for program code: its name keeps its letters, and the same file is used again. */
  isCode?: boolean;
}

/**
 * The same for program code. A file of Matlab has the name of the function in it, so capital
 * letters and "_" stay. LaTeX can read both.
 */
function cleanCodeName(name: string): string | null {
  const clean = name
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .replace(/[^a-zA-Z0-9_]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return clean === '' || RESERVED.test(clean.toLowerCase()) ? null : clean;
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

  // Also different from names with another ending, because the label comes from the name. Program
  // code keeps its name if it can: beam.m and beam.py often belong together.
  const nameOf = (entry: string) => (added.isCode ? entry : path.parse(entry).name).toLowerCase();
  const taken = new Set((await fs.readdir(folder)).map(nameOf));
  const base = added.isCode ? cleanCodeName(added.name) : cleanName(added.name);
  for (let number = 1; ; number++) {
    const candidate =
      base === null ? `${added.otherName}-${number}` : number === 1 ? base : `${base}-${number}`;
    const fileName = `${candidate}.${added.ending}`;
    if (taken.has(added.isCode ? fileName.toLowerCase() : candidate)) {
      if (added.isCode && (await hasContents(path.join(folder, fileName), added.bytes))) {
        return `${added.folder}/${fileName}`;
      }
      continue;
    }
    try {
      // "wx" fails if the file exists, even if it was created a moment ago.
      await fs.writeFile(path.join(folder, fileName), added.bytes, { flag: 'wx' });
      return `${added.folder}/${fileName}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** True if a file has exactly these contents. */
async function hasContents(file: string, bytes: Uint8Array): Promise<boolean> {
  const old = await fs.readFile(file).catch(() => null);
  return old?.equals(bytes) ?? false;
}
