/**
 * The folders of the second copies, and the small files in them that say what they are.
 *
 *   E:\Copies                              the place, which the user chooses once
 *     reda-copies.json                     its id, to tell it from another drive with that letter
 *     Bachelor thesis (3f0a91c2d4e5)       one project
 *       reda-copy.json                     its name and the time of the last copy
 *       reda-files.json                    size and time of every copied file
 *       project                            the files, with the history in .reda/history
 *       older files                        what was deleted or replaced in the project
 *       unfinished                         files that are being written now
 *
 * A copy can come from someone else, so nothing in these files is trusted.
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileNameFor } from '../latex/documentTitle.ts';
import { prepareRedaFolder, REDA_FOLDER } from '../project/hiddenFolder.ts';
import { isInside, ProjectFileError } from '../project/projectFiles.ts';
import { writeWhole } from '../project/writeWhole.ts';

export const PLACE_FILE = 'reda-copies.json';
export const COPY_FILE = 'reda-copy.json';
export const FILES_FILE = 'reda-files.json';
export const PROJECT_FOLDER = 'project';
export const OLDER_FOLDER = 'older files';
export const UNFINISHED_FOLDER = 'unfinished';
/** File in .reda with the random id of a project. */
const PROJECT_ID_FILE = 'project-id';

/** More than Reda ever writes. Reading a huge file from someone else would block the window. */
const MAX_JSON_BYTES = 20 * 1024 ** 2;

export const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** What is known about one copy. */
export interface CopyInfo {
  /** The key of the project; see keyOf. */
  key: string;
  name: string;
  computer: string;
  lastCopy: number | null;
  /** False from the first change of a copy until everything is written. */
  isComplete: boolean;
}

/** Reads a file with JSON. Returns an empty object if it is missing, damaged or a link. */
export async function readJson(file: string): Promise<Record<string, unknown>> {
  try {
    const stats = await fs.lstat(file);
    if (!stats.isFile() || stats.size > MAX_JSON_BYTES) return {};
    return Object(JSON.parse(await fs.readFile(file, 'utf8'))) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Reads what is known about a copy, or null if the folder is not one. */
export async function readCopyInfo(folder: string): Promise<CopyInfo | null> {
  const { key, name, computer, lastCopy, isComplete } = await readJson(
    path.join(folder, COPY_FILE),
  );
  if (typeof key !== 'string' || typeof name !== 'string') return null;
  const isTime = typeof lastCopy === 'number' && Math.abs(lastCopy) <= 8.64e15;
  return {
    key,
    // The name also becomes the name of a folder.
    name: fileNameFor(name, 'Project'),
    computer: typeof computer === 'string' ? computer.slice(0, 80) : '',
    lastCopy: isTime ? lastCopy : null,
    isComplete: isComplete === true,
  };
}

/** Makes a folder a place for second copies, and returns its id. */
export async function preparePlace(folder: string): Promise<string> {
  const known = await placeId(folder);
  if (known) return known;
  const id = randomUUID();
  const about = 'Reda keeps second copies of projects in this folder. Do not delete this file.';
  await writeWhole(path.join(folder, PLACE_FILE), `${JSON.stringify({ about, id }, null, 2)}\n`);
  return id;
}

/** Returns the id of a place, or null if the folder is not one or is not there. */
export async function placeId(folder: string): Promise<string | null> {
  const { id } = await readJson(path.join(folder, PLACE_FILE));
  return typeof id === 'string' ? id : null;
}

/** True when a folder is a place for second copies, or somewhere in one. */
export async function isInPlace(folder: string): Promise<boolean> {
  for (let current = folder; ; current = path.dirname(current)) {
    if (await placeId(current)) return true;
    if (current === path.dirname(current)) return false;
  }
}

/** Explains why a project cannot have its second copy in a place, or returns null. */
export function problemWithPlace(root: string, place: string): string | null {
  if (isInside(root, place)) {
    return 'The folder for the second copies is inside this project. Choose a folder somewhere else.';
  }
  if (isInside(place, root)) {
    return 'This project is inside the folder for the second copies, so Reda does not copy it.';
  }
  return null;
}

/**
 * Returns the random id of a project, and gives it one if it has none.
 *
 * It is only one part of the key, because a copy made in the file manager has the same id.
 */
async function projectId(root: string): Promise<string> {
  const folder = await prepareRedaFolder(root);
  // In a project from someone else, the folder could be a link to another place.
  if ((await fs.realpath(folder)) !== path.join(await fs.realpath(root), REDA_FOLDER)) {
    throw new ProjectFileError('The folder .reda is a link, so Reda cannot copy this project.');
  }
  const file = path.join(folder, PROJECT_ID_FILE);
  await fs.writeFile(file, `${randomUUID()}\n`, { flag: 'wx' }).catch((error: unknown) => {
    if (codeOf(error) !== 'EEXIST') throw error;
  });
  const stats = await fs.lstat(file);
  const id = stats.isFile() && stats.size < 100 ? (await fs.readFile(file, 'utf8')).trim() : '';
  // An empty file is left after a power cut.
  if (id.length >= 32) return id;
  await fs.rm(file, { force: true });
  await writeWhole(file, `${randomUUID()}\n`);
  return (await fs.readFile(file, 'utf8')).trim();
}

/**
 * Returns the key that tells the copies of different projects apart.
 *
 * It depends on the project, the computer and the folder. So these never share a copy: a project
 * and its duplicate made in the file manager, a restored project and the original, a new project
 * in the folder of a deleted one, and one project that a cloud program keeps on two computers.
 *
 * @param computer A random id that Reda has given this computer.
 */
export async function keyOf(root: string, computer: string): Promise<string> {
  const parts = JSON.stringify([await projectId(root), computer, root]);
  return createHash('sha256').update(parts).digest('hex').slice(0, 12);
}

/** The name of the folder for one project. The key keeps projects with the same name apart. */
export function copyFolderName(root: string, key: string): string {
  return `${fileNameFor(path.basename(root), 'Project')} (${key})`;
}

/**
 * Creates a folder in another one if it is missing.
 *
 * @returns Its full path. Throws if it is a link, because writing could then change files anywhere.
 */
export async function ownFolder(parent: string, name: string): Promise<string> {
  const folder = path.join(parent, name);
  await fs.mkdir(folder).catch((error: unknown) => {
    if (codeOf(error) !== 'EEXIST') throw error;
  });
  if (!(await isRealFolder(folder))) {
    throw new ProjectFileError(
      `${name} in the second copy is not a normal folder. Rename or remove it there.`,
    );
  }
  return folder;
}

/** True for a folder that exists and is not a link. */
export async function isRealFolder(folder: string): Promise<boolean> {
  return (await fs.lstat(folder).catch(() => null))?.isDirectory() === true;
}
