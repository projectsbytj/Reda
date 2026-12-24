/**
 * Saves a pasted or dropped image in the project, ready to use in a document.
 */

import { imageTypeOf, MAX_IMAGE_BYTES } from './imageTypes.ts';
import { ProjectFileError } from './projectFiles.ts';
import { saveNewFile } from './saveNewFile.ts';

/** Where images go, next to the main document. */
const IMAGE_FOLDER = 'figures';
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

  return saveNewFile(root, file, {
    folder: IMAGE_FOLDER,
    name,
    otherName: 'figure',
    ending: type,
    bytes,
  });
}
