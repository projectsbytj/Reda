/**
 * Finds the projects in a folder with second copies, and brings one of them back into a new
 * folder. The copy is only read, so this also works from a drive that cannot be written.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { History } from '../history/history.ts';
import { createFolder } from '../project/newDocument.ts';
import { prepareRedaFolder, REDA_FOLDER } from '../project/hiddenFolder.ts';
import { isInside, ProjectFileError } from '../project/projectFiles.ts';
import { renameWithPatience } from '../project/writeWhole.ts';
import {
  codeOf,
  isInPlace,
  isRealFolder,
  ownFolder,
  PROJECT_FOLDER,
  readCopyInfo,
  type CopyInfo,
} from './copyFolder.ts';
import { copyFile, LeftOutError, type Writing } from './copyFile.ts';
import { copyObjects, findHistory, prepareHistory, readRefs, writeRefs } from './copyHistory.ts';
import { listEntries } from './listEntries.ts';
import type { LeftOut } from './secondCopy.ts';

/** A folder that someone chose by mistake can have very many others in it. */
const MAX_FOLDERS = 1000;
/** Characters that change the meaning of a path on Windows, although a name on Linux can have them. */
const UNSAFE = process.platform === 'win32' ? /[<>:"\\|?*]|[. ]$/ : /\\/;

/** A copy on the disk. */
export interface CopyOnDisk extends CopyInfo {
  /** Full path of its folder. */
  folder: string;
}

/** What was brought back. */
export interface RestoredCopy {
  /** Full path of the new folder. */
  folder: string;
  /** Files that could not be brought back. */
  leftOut: LeftOut[];
}

/**
 * Lists the projects in a folder with second copies, the newest copy first.
 *
 * @param folder The place of all copies. The folder of one copy works too, and so does its folder
 *   "project", because people choose what looks like their project.
 */
export async function listCopies(folder: string): Promise<CopyOnDisk[]> {
  const read = async (place: string): Promise<CopyOnDisk[]> => {
    const info = await readCopyInfo(place);
    return info && (await isRealFolder(path.join(place, PROJECT_FOLDER)))
      ? [{ ...info, folder: place }]
      : [];
  };
  let names: string[];
  try {
    names = await fs.readdir(folder);
  } catch (error) {
    throw new ProjectFileError(
      codeOf(error) === 'EACCES' || codeOf(error) === 'EPERM'
        ? 'Reda may not read this folder.'
        : 'This folder is not there now. Connect the drive, or choose another folder.',
    );
  }
  const own = await read(folder);
  if (own.length > 0) return own;
  if (path.basename(folder) === PROJECT_FOLDER) {
    const parent = await read(path.dirname(folder));
    if (parent.length > 0) return parent;
  }
  const copies: CopyOnDisk[] = [];
  for (const name of names.slice(0, MAX_FOLDERS)) {
    const place = path.join(folder, name);
    if (await isRealFolder(place)) copies.push(...(await read(place)));
  }
  return copies.sort((a, b) => (b.lastCopy ?? 0) - (a.lastCopy ?? 0));
}

/**
 * Copies a project from a second copy into a new folder. Nothing that exists is changed.
 *
 * The new folder has no id of a project, so it later gets a second copy of its own.
 *
 * @param copy Full path of the folder of the copy.
 * @param parent Full path of the folder that gets the new one.
 */
export async function restoreCopy(copy: string, parent: string): Promise<RestoredCopy> {
  const info = await readCopyInfo(copy);
  const source = path.join(copy, PROJECT_FOLDER);
  if (!info || !(await isRealFolder(source))) {
    throw new ProjectFileError('This second copy is not there anymore.');
  }
  if (isInside(copy, parent) || (await isInPlace(parent))) {
    throw new ProjectFileError(
      'This folder is for second copies. Choose another one for the project, such as your documents.',
    );
  }
  const { files, links, unreadable } = await listEntries(source);
  const leftOut: LeftOut[] = [
    ...links.map((file) => ({ file, reason: 'It is a link, and Reda does not follow it.' })),
    ...unreadable.map((file) => ({ file, reason: 'Reda could not read it.' })),
  ];

  const folder = await createFolder(parent, info.name);
  try {
    const reda = await prepareRedaFolder(folder);
    const writing: Writing = {
      unfinished: await ownFolder(reda, 'unfinished'),
      touched: new Set(),
    };
    for (const file of files.keys()) {
      try {
        const target = path.join(folder, file);
        // The names come from the drive, so this should never happen.
        if (!isInside(folder, target) || file.split('/').some((part) => UNSAFE.test(part))) {
          throw new LeftOutError('This name is not allowed on this computer.');
        }
        await fs.mkdir(path.dirname(target), { recursive: true });
        await copyFile(writing, path.join(source, file), async () => {
          // Another name with other capitals can be the same file on this computer.
          if (await fs.lstat(target).catch(() => null)) {
            throw new LeftOutError('Another file has the same name on this computer.');
          }
          return target;
        });
      } catch (error) {
        if (!(error instanceof LeftOutError)) throw error;
        if (!(await isRealFolder(source))) {
          throw new ProjectFileError('The drive with the second copy is not there anymore.');
        }
        leftOut.push({ file, reason: error.message });
      }
    }
    const problem = await restoreHistory(source, folder, writing);
    if (problem) leftOut.push({ file: 'Version history', reason: problem });
    await fs.rm(writing.unfinished, { recursive: true, force: true });
    return { folder, leftOut };
  } catch (error) {
    // Only what this call has made a moment ago, so nothing of the user can be in it.
    await fs.rm(folder, { recursive: true, force: true });
    if (codeOf(error) === 'ENOSPC') {
      throw new ProjectFileError(`There is not enough room in ${parent}. Choose another place.`);
    }
    throw error;
  }
}

/**
 * Copies the history of a project into the restored one.
 *
 * @returns What is wrong with it, or null.
 */
async function restoreHistory(
  source: string,
  folder: string,
  writing: Writing,
): Promise<string | null> {
  const history = await findHistory(source);
  if (!history) return null;
  const reda = path.join(folder, REDA_FOLDER);
  const gitdir = await ownFolder(reda, 'history');
  await prepareHistory(gitdir);
  const damaged = await copyObjects(history, gitdir, writing, new Set());
  await writeRefs(history, gitdir, await readRefs(history), writing);
  try {
    await new History(folder).check();
  } catch (error) {
    if (codeOf(error) === 'ENOSPC') throw error;
    // Without the newest version, Reda could never save another one.
    await renameWithPatience(gitdir, path.join(reda, 'damaged-history'));
    return 'It is damaged in the second copy, so Reda starts a new one.';
  }
  return damaged > 0 ? 'Some older versions are damaged in the second copy.' : null;
}
