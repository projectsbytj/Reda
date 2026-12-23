/**
 * Saves a pasted or dropped image in the project, ready to use in a document.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { imageTypeOf, MAX_IMAGE_BYTES } from './imageTypes.ts';
import { isInside, ProjectFileError } from './projectFiles.ts';
import { mainDocumentOf } from './rootDocument.ts';

/** Where images go, next to the main document. */
const IMAGE_FOLDER = 'figures';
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

/**
 * Saves an image in the folder "figures" next to the main document. It never replaces a file.
 *
 * @param root Project folder.
 * @param file The LaTeX file that will show the image, relative to the project folder.
 * @param name Original name of the image, if it had one.
 * @returns The path to write in the document. LaTeX starts at the folder of the main
 *   document, also for a file that is included from another folder.
 */
export async function saveImage(
  root: string,
  file: string,
  name: string,
  bytes: Uint8Array,
): Promise<string> {
  const type = imageTypeOf(bytes);
  if (!type) {
    throw new ProjectFileError(
      'LaTeX cannot use this type of image. Save it as PNG, JPG or PDF first.',
    );
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ProjectFileError('This image is larger than 100 MB. Make it smaller first.');
  }

  const realRoot = await fs.realpath(root);
  const main = await mainDocumentOf(realRoot, file);
  const folder = path.join(path.dirname(main), IMAGE_FOLDER);
  await fs.mkdir(folder, { recursive: true });
  // The folder can be a link to a place outside the project.
  if (!isInside(realRoot, await fs.realpath(folder))) {
    throw new ProjectFileError(`The folder ${IMAGE_FOLDER} is outside the project folder.`);
  }

  // Also different from names with another ending, because the label comes from the name.
  const taken = new Set(
    (await fs.readdir(folder)).map((entry) => path.parse(entry).name.toLowerCase()),
  );
  const base = cleanName(name);
  for (let number = 1; ; number++) {
    const candidate =
      base === null ? `figure-${number}` : number === 1 ? base : `${base}-${number}`;
    if (taken.has(candidate)) continue;
    const fileName = `${candidate}.${type}`;
    try {
      // "wx" fails if the file exists, even if it was created a moment ago.
      await fs.writeFile(path.join(folder, fileName), bytes, { flag: 'wx' });
      return `${IMAGE_FOLDER}/${fileName}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}
