/**
 * Reads an image of a document, so that the visual view can show it.
 *
 * It looks in the same places as LaTeX, and only inside the project folder: a document
 * from someone else must not be able to show, or even find, other files of the computer.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { relativeToProject } from './compileProjectFile.ts';
import type { ImageResult } from './imageResult.ts';
import { imageTypeOf, MAX_IMAGE_BYTES } from './imageTypes.ts';
import { isInside } from './projectFiles.ts';
import { mainDocumentOf, readOrNull } from './rootDocument.ts';

/**
 * The endings that Tectonic adds to a name without one, in its order. Its list also has
 * types that it finds but cannot use; those are left out.
 */
const ENDINGS = ['.pdf', '.PDF', '.png', '.PNG', '.jpg', '.JPG', '.jpeg', '.JPEG'];

/** Finds the folders of \graphicspath{{one/}{two/}}. */
function graphicsFolders(text: string): string[] {
  const code = text.replace(/(?<!\\)%.*$/gm, '');
  // If there are several, LaTeX uses the last one.
  const list = [...code.matchAll(/\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/g)].at(-1)?.[1];
  return [...(list ?? '').matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]!.trim());
}

/**
 * Reads an image that a document shows with \includegraphics.
 *
 * @param root Project folder.
 * @param file The LaTeX file with the command, relative to the project folder.
 * @param image The image as it is written there.
 */
export async function readImage(root: string, file: string, image: string): Promise<ImageResult> {
  const realRoot = await fs.realpath(root);
  // LaTeX starts at the folder of the main document, also in included files.
  const main = await mainDocumentOf(realRoot, file);
  const folders = ['', ...graphicsFolders(readOrNull(main) ?? '')];
  // LaTeX writes quotes around names with spaces, but they are not part of the name.
  const name = image.replaceAll('"', '').trim();

  let isOutside = false;
  for (const ending of path.extname(name) ? ['', ...ENDINGS] : ENDINGS) {
    for (const folder of folders) {
      const target = path.resolve(path.dirname(main), folder, name + ending);
      // Checked before the disk is touched. Only asking for a file on another computer
      // could already tell that computer who is asking.
      if (!isInside(realRoot, target)) {
        isOutside = true;
        continue;
      }
      const realTarget = await fs.realpath(target).catch(() => null);
      if (!realTarget) continue;
      // A link inside the project can lead outside.
      if (!isInside(realRoot, realTarget)) return { status: 'outside' };
      const stats = await fs.stat(realTarget);
      if (!stats.isFile()) continue;
      if (stats.size > MAX_IMAGE_BYTES) return { status: 'unsupported' };
      const bytes = new Uint8Array(await fs.readFile(realTarget));
      const type = imageTypeOf(bytes);
      if (!type) return { status: 'unsupported' };
      return { status: 'found', file: relativeToProject(realRoot, target), type, bytes };
    }
  }
  return { status: isOutside ? 'outside' : 'missing' };
}
