/**
 * Creates the hidden folders in which Reda keeps its own files next to the user's.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Creates a folder that file managers hide.
 *
 * On Linux the dot in its name is enough; Windows needs the "hidden" attribute as well.
 */
export async function createHiddenFolder(folder: string): Promise<void> {
  const created = await fs.mkdir(folder, { recursive: true });
  if (!created || process.platform !== 'win32') return;
  const attrib = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'attrib.exe');
  // "created" is the outermost new folder: hiding .build also hides .build/ai inside it.
  // Only cosmetic, so a failure is ignored.
  await new Promise<void>((resolve) => execFile(attrib, ['+h', created], () => resolve()));
}
