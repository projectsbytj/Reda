/**
 * Copies one file so that it arrives completely or not at all: first under another name in a
 * folder for unfinished files, then to the disk itself, and only then it gets its real name.
 * A USB drive that is pulled out in the middle therefore never has half a file with a good name.
 */

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { renameWithPatience } from '../project/writeWhole.ts';
import { codeOf } from './copyFolder.ts';
import type { FileState } from './listEntries.ts';

const CHUNK_BYTES = 1024 ** 2;
/** Attempts for a file that changes while it is read, such as the log of a running program. */
const ATTEMPTS = 3;
/** Never follows a link. Windows does not have this flag, and the caller has looked before. */
const READ = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

/** One file cannot be copied, but the others can. The message is for the user. */
export class LeftOutError extends Error {
  /** True if it can work a few minutes later. */
  readonly isTemporary: boolean;

  constructor(message: string, isTemporary = false) {
    super(message);
    this.isTemporary = isTemporary;
  }
}

/** Where files are written before they are complete, and how the user can stop it. */
export interface Writing {
  /** Full path of a folder on the same drive as the targets. */
  unfinished: string;
  /** Folders with new names in them that may not be on the disk itself yet. */
  touched: Set<string>;
  signal?: AbortSignal | undefined;
}

/** Makes sure that a file is on the disk and not only on its way. */
async function flush(handle: FileHandle): Promise<void> {
  try {
    await handle.sync();
  } catch (error) {
    // Some network drives cannot do this. A full disk is often reported only here.
    if (['ENOSPC', 'EDQUOT', 'EIO'].includes(codeOf(error) ?? '')) throw error;
  }
}

/**
 * Waits until the names of all finished files are on the disk. Without this, a drive that is
 * pulled out could have a newer file but not the older one that it needs.
 */
export async function flushFolders({ touched }: Writing): Promise<void> {
  // Windows cannot do this for a folder, and writes the names to a USB drive at once.
  if (process.platform !== 'win32') {
    for (const folder of touched) {
      const handle = await fs.open(folder, 'r').catch(() => null);
      if (!handle) continue;
      await flush(handle).finally(() => handle.close());
    }
  }
  touched.clear();
}

/** True for a file that another program keeps to itself at the moment. */
export const isLocked = (error: unknown) =>
  ['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error) ?? '');

/** Turns the problem with one locked file of the copy into one that concerns only this file. */
export function copyProblem(error: unknown): unknown {
  return isLocked(error)
    ? new LeftOutError('Another program is using the file in the second copy.', true)
    : error;
}

/** Creates a file in the folder for unfinished files and fills it. */
async function writeUnfinished(
  { unfinished }: Writing,
  fill: (handle: FileHandle) => Promise<void>,
): Promise<string> {
  const temporary = path.join(unfinished, 'copy.tmp');
  await fs.rm(temporary, { force: true });
  const handle = await fs.open(temporary, 'wx');
  try {
    await fill(handle);
    await flush(handle);
  } catch (error) {
    await handle.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
  await handle.close();
  return temporary;
}

/** Gives a finished file its real name. */
async function finish(writing: Writing, temporary: string, target: string): Promise<void> {
  try {
    await renameWithPatience(temporary, target);
    writing.touched.add(path.dirname(target));
  } catch (error) {
    const code = codeOf(error) ?? '';
    // Without the unfinished file, the drive is gone. Otherwise only this name is the problem.
    if (!(await fs.lstat(temporary).catch(() => null))) throw error;
    await fs.rm(temporary, { force: true }).catch(() => {});
    if (['EINVAL', 'ENAMETOOLONG', 'EILSEQ', 'ENOENT'].includes(code)) {
      throw new LeftOutError('The other drive cannot store a file with this name.');
    }
    throw copyProblem(error);
  }
}

/** Writes a small file completely or not at all. Its folder must exist. */
export async function writeCopied(
  writing: Writing,
  target: string,
  data: string | Uint8Array,
): Promise<void> {
  const temporary = await writeUnfinished(writing, (handle) => handle.writeFile(data));
  await finish(writing, temporary, target);
}

/** Turns a problem with reading into one that concerns only this file. */
function readProblem(error: unknown): Error {
  return codeOf(error) === 'ENOENT'
    ? new LeftOutError('The file was deleted or renamed while Reda copied.', true)
    : new LeftOutError('Reda could not read it. Another program may be using it.', true);
}

/**
 * Copies a file.
 *
 * @param place Prepares the target just before the complete file goes there, for example by
 *   moving an older one away. Returns its full path.
 * @returns Size and time of the original, as it was copied.
 */
export async function copyFile(
  writing: Writing,
  source: string,
  place: () => Promise<string>,
): Promise<FileState> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const reading = await fs.open(source, READ).catch((error: unknown) => {
      throw readProblem(error);
    });
    try {
      const before = await reading.stat();
      if (!before.isFile()) throw new LeftOutError('It is not a normal file.');
      let copied = 0;
      const temporary = await writeUnfinished(writing, async (handle) => {
        const chunk = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, before.size + 1));
        for (;;) {
          writing.signal?.throwIfAborted();
          const { bytesRead } = await reading.read(chunk, 0, chunk.length).catch((error) => {
            throw readProblem(error);
          });
          if (bytesRead === 0) break;
          copied += bytesRead;
          await handle.writeFile(chunk.subarray(0, bytesRead)).catch((error: unknown) => {
            if (codeOf(error) !== 'EFBIG') throw error;
            throw new LeftOutError('The other drive cannot store a file of this size.');
          });
        }
      });
      const after = await reading.stat();
      const isSame = after.size === before.size && after.mtimeMs === before.mtimeMs;
      if (copied !== before.size || !isSame) continue;
      // Shows the user how old the file is. Reda itself does not need it.
      await fs.utimes(temporary, before.atime, before.mtime).catch(() => {});
      await finish(writing, temporary, await place());
      return { size: before.size, mtimeMs: before.mtimeMs };
    } finally {
      await reading.close().catch(() => {});
    }
  }
  throw new LeftOutError('The file changed all the time while Reda copied it.', true);
}

/**
 * Returns the hash of a file.
 *
 * @param hash Has already seen what comes before the contents.
 */
export async function hashOf(
  file: string,
  hash = createHash('sha1'),
  signal?: AbortSignal,
): Promise<string> {
  const handle = await fs.open(file, READ);
  try {
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    for (;;) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(chunk, 0, chunk.length);
      if (bytesRead === 0) return hash.digest('hex');
      hash.update(chunk.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
}

/** The id that Git gives to the contents of a file. */
export async function gitIdOf(file: string, size: number, signal?: AbortSignal): Promise<string> {
  return hashOf(file, createHash('sha1').update(`blob ${size}\0`), signal);
}
