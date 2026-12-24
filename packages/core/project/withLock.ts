/**
 * Lets only one program at a time change something. The app and the MCP server are separate
 * programs, and both write into the hidden folder of a project.
 */

import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { ProjectFileError } from './projectFiles.ts';

/** How long to wait for another program, such as the MCP server, that saves a version. */
const LOCK_WAIT_MS = 10_000;
/** After this time, a lock counts as left behind, whatever its program is doing. */
const LOCK_STALE_MS = 2 * 60_000;
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** True when the program with this number does not run anymore; false when that is unknown. */
function hasEnded(pid: string): boolean {
  if (!/^\d+$/.test(pid)) return false;
  try {
    // Signal 0 only checks whether the program exists.
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return codeOf(error) === 'ESRCH';
  }
}

/**
 * Runs a task while no other program has the same lock.
 *
 * @param lock Full path of the file that stands for the lock. Its folder must exist.
 * @param message Told to the user if the other program takes too long.
 */
export async function withLock<T>(
  lock: string,
  message: string,
  task: () => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await fs.writeFile(lock, `${process.pid}`, { flag: 'wx' });
      break;
    } catch (error) {
      // Windows reports EPERM for a moment after the other program has removed its lock.
      if (codeOf(error) !== 'EEXIST' && codeOf(error) !== 'EPERM') throw error;
      const stats = await fs.stat(lock).catch(() => null);
      const isLeftBehind =
        stats &&
        (Date.now() - stats.mtimeMs > LOCK_STALE_MS ||
          hasEnded(await fs.readFile(lock, 'utf8').catch(() => '')));
      if (isLeftBehind) await fs.rm(lock, { force: true });
      else if (Date.now() < deadline) await sleep(100);
      else if (!stats) throw error;
      else throw new ProjectFileError(message);
    }
  }
  try {
    return await task();
  } finally {
    await fs.rm(lock, { force: true });
  }
}
