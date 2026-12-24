/** Data files for tables and plots: adding one to the project, and reading it again. */

import fs from 'node:fs/promises';
import path from 'node:path';
import { decodeData } from '../data/readData.ts';
import { isInside, ProjectFileError } from './projectFiles.ts';
import { mainDocumentOf } from './rootDocument.ts';
import { saveNewFile } from './saveNewFile.ts';

const DATA_FILE = /\.(csv|tsv)$/i;
/** A file of this size has far more points than a plot can show. */
const MAX_DATA_BYTES = 20_000_000;
/** Characters with a meaning in LaTeX, also in the name of a file. */
const UNUSABLE = /[%#{}~^$\\]/;

/**
 * Makes a data file ready for a document. A file in the project stays where it is, so that
 * the document follows it. Any other file is copied to the folder "data".
 *
 * @param file The LaTeX file that will use the data, relative to the project folder.
 * @param source Full path of the data file; empty if it has none.
 * @returns The path to write in the document.
 */
export async function addDataFile(
  root: string,
  file: string,
  name: string,
  source: string,
  bytes: Uint8Array,
): Promise<string> {
  const ending = DATA_FILE.exec(name)?.[1]?.toLowerCase();
  if (!ending) throw new ProjectFileError('Reda can only read data from .csv and .tsv files.');
  if (bytes.length > MAX_DATA_BYTES) {
    throw new ProjectFileError('This data file is larger than 20 MB. Make it smaller first.');
  }
  const realRoot = await fs.realpath(root);
  const realSource = source && (await fs.realpath(source).catch(() => ''));
  if (realSource && DATA_FILE.test(realSource) && isInside(realRoot, realSource)) {
    const main = await mainDocumentOf(realRoot, file);
    const relative = path.relative(path.dirname(main), realSource).split(path.sep).join('/');
    if (UNUSABLE.test(relative)) {
      throw new ProjectFileError(
        `LaTeX cannot read ${relative}, because of a special character in its name. Rename it first.`,
      );
    }
    return relative;
  }
  return saveNewFile(root, file, { folder: 'data', name, otherName: 'data', ending, bytes });
}

/**
 * Reads a data file that a document names.
 *
 * @param data The path in the document.
 * @returns Null if there is no such file in the project.
 */
export async function readDataFile(
  root: string,
  file: string,
  data: string,
): Promise<string | null> {
  const realRoot = await fs.realpath(root);
  const target = path.resolve(path.dirname(await mainDocumentOf(realRoot, file)), data);
  // Checked before the disk is touched, as in readImage.
  if (!DATA_FILE.test(target) || !isInside(realRoot, target)) return null;
  const realTarget = await fs.realpath(target).catch(() => null);
  if (!realTarget || !isInside(realRoot, realTarget) || !DATA_FILE.test(realTarget)) return null;
  if ((await fs.stat(realTarget)).size > MAX_DATA_BYTES) return null;
  return decodeData(await fs.readFile(realTarget));
}
