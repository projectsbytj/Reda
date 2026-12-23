/**
 * The sample document for someone who has none yet.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { createFile } from '@reda/core';
import sampleText from '../sample/main.tex?raw';

const FOLDER = 'Reda sample';

/**
 * Returns the folder with the user's own copy of the sample. It is made the first time and
 * never replaced, because the user may have changed it.
 */
export async function prepareSample(): Promise<string> {
  const folder = path.join(app.getPath('documents'), FOLDER);
  await fs.mkdir(folder, { recursive: true });
  const isThere = (await fs.readdir(folder)).some((name) => name.endsWith('.tex'));
  if (!isThere) await createFile(folder, 'main.tex', sampleText);
  return folder;
}
