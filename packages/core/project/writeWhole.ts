/**
 * Writes a file completely or not at all, by giving a finished copy its final name.
 */

import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** Gives a file another name. Replaces a file that has that name already. */
export async function renameWithPatience(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      // On Windows, a virus scanner or a cloud program can hold a file for a moment.
      if (attempt === 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error) ?? '')) {
        throw error;
      }
      await sleep(20 * attempt);
    }
  }
}

/** Writes a file with a temporary name next to it first, and then renames it. */
export async function writeWhole(
  file: string,
  data: string | Uint8Array,
  options?: Parameters<typeof fs.writeFile>[2],
): Promise<void> {
  const copy = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(copy, data, options);
    await renameWithPatience(copy, file);
  } catch (error) {
    await fs.rm(copy, { force: true });
    throw error;
  }
}
