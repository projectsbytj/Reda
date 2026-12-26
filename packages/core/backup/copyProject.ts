/**
 * Brings the second copy of one project up to date.
 *
 * The order matters, because a drive can disappear at any moment:
 *
 *   1. new contents of the version history, which nothing in the copy points to yet
 *   2. the files of the project
 *   3. the names of the newest versions, which make the new history visible
 *   4. the note that the copy is complete
 *
 * Nothing in the copy is ever deleted. A file that was deleted in the project, and the older
 * contents of a file that the history does not have, go to the folder "older files".
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REDA_FOLDER } from '../project/hiddenFolder.ts';
import { ProjectFileError } from '../project/projectFiles.ts';
import { renameWithPatience } from '../project/writeWhole.ts';
import {
  codeOf,
  COPY_FILE,
  copyFolderName,
  FILES_FILE,
  OLDER_FOLDER,
  ownFolder,
  PROJECT_FOLDER,
  readCopyInfo,
  readJson,
  UNFINISHED_FOLDER,
} from './copyFolder.ts';
import {
  copyFile,
  copyProblem,
  flushFolders,
  gitIdOf,
  hashOf,
  LeftOutError,
  writeCopied,
  type Writing,
} from './copyFile.ts';
import { copyObjects, findHistory, prepareHistory, readRefs, writeRefs } from './copyHistory.ts';
import { listEntries, type FileState } from './listEntries.ts';
import type { LeftOut } from './secondCopy.ts';

/** The history has no files that are larger, so there is no need to look for them. */
const MAX_HISTORY_BYTES = 50 * 1024 ** 2;
/** A file changed this recently could change again without getting a new time. */
const RECENT_MS = 2000;
/** Drives with the file system FAT store times only in steps of two seconds. */
const TIME_STEP_MS = 2000;
/** Files that LaTeX makes from a .tex file with the same name. */
const OUTPUT =
  /\.(?:pdf|aux|log|toc|lof|lot|out|bbl|blg|bcf|run\.xml|fls|fdb_latexmk|synctex(?:\.gz)?|nav|snm|xdv)$/i;

/** What Reda knows about a copied file: its original, and how the copy looked right after. */
interface KnownFile extends FileState {
  copiedMtimeMs: number;
}

export interface CopyOptions {
  signal?: AbortSignal | undefined;
  /** Contents of the history that were compared before; kept between copies by the caller. */
  checked?: Set<string>;
  now?: () => number;
}

export interface CopyResult {
  /** Full path of the folder of this copy. */
  folder: string;
  leftOut: LeftOut[];
  /** True if another copy in a few minutes can have files that this one has not. */
  isWorthRepeating: boolean;
  /** True if something was written. */
  hasChanged: boolean;
}

/** Reads the list of copied files. Something invalid only means that a file is compared again. */
async function readKnownFiles(folder: string): Promise<Map<string, KnownFile>> {
  const known = new Map<string, KnownFile>();
  const { files } = await readJson(path.join(folder, FILES_FILE));
  for (const [file, value] of Object.entries(Object(files) as Record<string, unknown>)) {
    if (!Array.isArray(value)) continue;
    const [size, mtimeMs, copiedMtimeMs] = value as unknown[];
    if (
      typeof size === 'number' &&
      typeof mtimeMs === 'number' &&
      typeof copiedMtimeMs === 'number'
    ) {
      known.set(file, { size, mtimeMs, copiedMtimeMs });
    }
  }
  return known;
}

/** The date and time for the name of a folder, such as "2026-12-25 14.30.05". */
function folderTime(time: number): string {
  const date = new Date(time);
  const two = (value: number) => String(value).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('.')}`;
}

/**
 * Copies what has changed in a project.
 *
 * @param root Full path of the project.
 * @param place Full path of the folder with all second copies.
 * @param key Tells this project apart from others; see keyOf.
 */
export async function copyProject(
  root: string,
  place: string,
  key: string,
  { signal, checked = new Set(), now = Date.now }: CopyOptions = {},
): Promise<CopyResult> {
  await checkProject(root);
  const { files, links, unreadable } = await listEntries(root, signal);
  const leftOut: LeftOut[] = [
    ...links.map((file) => ({ file, reason: 'It is a link to another place.' })),
    ...unreadable.map((file) => ({ file, reason: 'Reda could not read it.' })),
  ];

  let isWorthRepeating = false;

  const folder = await ownFolder(place, copyFolderName(root, key));
  const target = await ownFolder(folder, PROJECT_FOLDER);
  // Only files that were never finished are in here, from a copy that was interrupted.
  await fs.rm(path.join(folder, UNFINISHED_FOLDER), { recursive: true, force: true });
  const writing: Writing = {
    unfinished: await ownFolder(folder, UNFINISHED_FOLDER),
    touched: new Set(),
    signal,
  };

  const info = await readCopyInfo(folder);
  const describe = (lastCopy: number | null, isComplete: boolean) =>
    writeCopied(
      writing,
      path.join(folder, COPY_FILE),
      `${JSON.stringify(
        { key, name: path.basename(root), computer: os.hostname(), lastCopy, isComplete },
        null,
        2,
      )}\n`,
    );
  let hasChanged = false;
  /** Says in the copy that it is not complete now. Must come before the first change. */
  const begin = async () => {
    if (hasChanged) return;
    hasChanged = true;
    await describe(info?.lastCopy ?? null, false);
  };

  // The names of the newest versions are read first. Their contents are complete at this moment,
  // and versions that are saved from now on wait for the next copy.
  const history = await findHistory(root);
  const refs = history && (await readRefs(history));
  let gitdir: string | null = null;
  if (history) {
    gitdir = await ownFolder(await ownFolder(target, REDA_FOLDER), 'history');
    await prepareHistory(gitdir);
    if ((await copyObjects(history, gitdir, writing, checked, begin)) > 0) {
      leftOut.push({ file: 'Version history', reason: 'Parts of it are damaged in the project.' });
    }
  }

  const older = folderTime(now());
  /** Moves something out of the way, to the folder "older files". Returns its new place. */
  const setAside = async (file: string): Promise<string> => {
    await begin();
    let parent = await ownFolder(await ownFolder(folder, OLDER_FOLDER), older);
    const parts = file.split('/');
    const name = parts.pop()!;
    for (const part of parts) parent = await ownFolder(parent, part);
    let moved = path.join(parent, name);
    for (let number = 2; await fs.lstat(moved).catch(() => null); number++) {
      moved = path.join(parent, `${number} ${name}`);
    }
    await renameWithPatience(path.join(target, file), moved).catch((error: unknown) => {
      throw copyProblem(error);
    });
    return moved;
  };

  const known = await readKnownFiles(folder);
  const copied = await listEntries(target, signal);
  // Deleted files first. On a drive that ignores capitals, "Intro.tex" would otherwise take the
  // renamed "intro.tex" with it.
  const isUnknown = (file: string) =>
    unreadable.some((other) => file === other || file.startsWith(`${other}/`));
  for (const file of [...copied.files.keys(), ...copied.links]) {
    signal?.throwIfAborted();
    if (files.has(file) || isUnknown(file)) continue;
    try {
      await setAside(file);
    } catch (error) {
      if (!(error instanceof LeftOutError)) throw error;
      leftOut.push({
        file,
        reason: 'It is deleted in the project, but in use in the second copy.',
      });
      isWorthRepeating = true;
      continue;
    }
    for (let parent = path.posix.dirname(file); parent !== '.';) {
      // Works only for an empty folder.
      await fs.rmdir(path.join(target, parent)).catch(() => {});
      parent = path.posix.dirname(parent);
    }
  }

  const folders = new Set<string>();
  /** Creates the folders for a file. */
  const prepareFolder = async (file: string) => {
    let current = '';
    for (const part of path.posix.dirname(file).split('/')) {
      if (part === '.') return;
      current = current === '' ? part : `${current}/${part}`;
      if (folders.has(current)) continue;
      const place = path.join(target, current);
      const stats = await fs.lstat(place).catch(() => null);
      if (stats && !stats.isDirectory()) await setAside(current);
      if (!stats?.isDirectory()) {
        await fs.mkdir(place).catch((error: unknown) => {
          if (!['EINVAL', 'ENAMETOOLONG', 'EILSEQ'].includes(codeOf(error) ?? '')) throw error;
          throw new LeftOutError('The other drive cannot store a folder with this name.');
        });
      }
      folders.add(current);
    }
  };

  /** The hash of a file in the copy. */
  const inCopy = (hash: Promise<string>) =>
    hash.catch((error: unknown) => {
      throw copyProblem(error);
    });
  /** True when the history in the copy has the contents that a file in the copy has now. */
  const isInHistory = async (file: string, size: number): Promise<boolean> => {
    if (!gitdir || size > MAX_HISTORY_BYTES) return false;
    const id = await inCopy(gitIdOf(path.join(target, file), size, signal));
    const object = path.join(gitdir, 'objects', id.slice(0, 2), id.slice(2));
    return (await fs.lstat(object).catch(() => null))?.isFile() === true;
  };
  /** True for a file that LaTeX makes again, so that older ones are worth nothing. */
  const isOutput = (file: string) => OUTPUT.test(file) && files.has(file.replace(OUTPUT, '.tex'));

  /** Files that were compared or copied and need no second look the next time. */
  const next = new Map<string, KnownFile>();
  const remember = async (file: string, { size, mtimeMs }: FileState) => {
    if (now() - mtimeMs < RECENT_MS) return;
    const stats = await fs.lstat(path.join(target, file));
    next.set(file, { size, mtimeMs, copiedMtimeMs: stats.mtimeMs });
  };
  const isUnchanged = (file: string, state: FileState): boolean => {
    const before = known.get(file);
    const there = copied.files.get(file);
    return (
      before?.size === state.size &&
      before.mtimeMs === state.mtimeMs &&
      // Someone can have changed the copy itself.
      there?.size === state.size &&
      Math.abs(there.mtimeMs - before.copiedMtimeMs) <= TIME_STEP_MS
    );
  };

  /** Names without their capitals, which some drives cannot tell apart. */
  const plainNames = new Map<string, string>();
  const ignoresCapitals = async () =>
    (await fs.lstat(path.join(folder, COPY_FILE.toUpperCase())).catch(() => null)) !== null;

  const update = async (file: string, state: FileState): Promise<void> => {
    const plain = file.toLowerCase();
    const twin = plainNames.get(plain);
    plainNames.set(plain, file);
    if (twin && (await ignoresCapitals())) {
      throw new LeftOutError(`On the other drive, it would have the same name as ${twin}.`);
    }
    if (isUnchanged(file, state)) {
      next.set(file, known.get(file)!);
      return;
    }
    const source = path.join(root, file);
    const there = copied.files.get(file);
    // Many programs give a file a new time without changing it, and so do some drives.
    if (there?.size === state.size) {
      const hash = await hashOf(source, undefined, signal).catch(() => null);
      if (hash && hash === (await inCopy(hashOf(path.join(target, file), undefined, signal)))) {
        await remember(file, state);
        return;
      }
    }
    await begin();
    await prepareFolder(file);
    let moved: string | null = null;
    try {
      const result = await copyFile(writing, source, async () => {
        const stats = await fs.lstat(path.join(target, file)).catch(() => null);
        const isWorthless =
          !stats || (stats.isFile() && (isOutput(file) || (await isInHistory(file, stats.size))));
        if (!isWorthless) moved = await setAside(file);
        return path.join(target, file);
      });
      await remember(file, result);
    } catch (error) {
      // The older file is better than none.
      if (moved && error instanceof LeftOutError) {
        await renameWithPatience(moved, path.join(target, file)).catch(() => {});
      }
      throw error;
    }
  };

  for (const [file, state] of files) {
    signal?.throwIfAborted();
    try {
      await update(file, state);
    } catch (error) {
      if (!(error instanceof LeftOutError)) throw error;
      // Not the file is the problem if the whole project has disappeared.
      await checkProject(root);
      leftOut.push({ file, reason: error.message });
      isWorthRepeating ||= error.isTemporary;
    }
  }

  await flushFolders(writing);
  if (history && refs && gitdir) await writeRefs(history, gitdir, refs, writing, begin);

  const list = JSON.stringify({
    files: Object.fromEntries(
      [...next].map(([file, { size, mtimeMs, copiedMtimeMs }]) => [
        file,
        [size, mtimeMs, copiedMtimeMs],
      ]),
    ),
  });
  const listFile = path.join(folder, FILES_FILE);
  if (list !== (await fs.readFile(listFile, 'utf8').catch(() => ''))) {
    await writeCopied(writing, listFile, list);
  }
  await flushFolders(writing);
  await describe(now(), true);
  // It is empty now. A folder with this name would only raise questions.
  await fs.rmdir(writing.unfinished).catch(() => {});
  return { folder, leftOut, isWorthRepeating, hasChanged };
}

/** Throws if the project itself is not there, which is not a problem of the copy. */
async function checkProject(root: string): Promise<void> {
  await fs.readdir(root).catch(() => {
    throw new ProjectFileError('The project folder cannot be read now.');
  });
}
