/**
 * Finds and reads the files of a project folder.
 *
 * Every request is checked against the project folder, so a path such as "../../secrets"
 * is refused no matter where it comes from.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** Files the editor can open: text files that belong to a LaTeX document. */
const TEXT_EXTENSIONS = new Set(['.tex', '.bib', '.sty', '.cls']);
/** Files that can change the PDF: LaTeX files, images and data for plots and tables. */
const DOCUMENT_FILE = /\.(?:tex|bib|sty|cls|png|jpe?g|pdf|eps|csv|tsv|dat|txt)$/i;
/** Characters that Windows does not allow; refusing them everywhere keeps projects portable. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"|?*\u0000-\u001f]/;
/** Stops the search in case someone opens a huge folder, such as a whole disk. */
const MAX_FILES = 2000;
const MAX_DEPTH = 8;

/** A problem whose message can be shown to the user as it is. */
export class ProjectFileError extends Error {}

/** True when a full path is in a folder or one of its subfolders. */
export function isInside(folder: string, target: string): boolean {
  const relative = path.relative(folder, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** True when the name has an ending that Reda can edit. */
export function isTextFile(file: string): boolean {
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

/** True when a file with this name can change the PDF. */
export function isDocumentFile(file: string): boolean {
  return DOCUMENT_FILE.test(file);
}

/**
 * Returns the full path for a file that may not exist yet, after checking that it is inside
 * the project and in a place that Reda shows.
 *
 * @param file Path relative to the project folder.
 * @returns The full path, and the relative one with "/" on every system.
 */
export async function resolveNewFile(
  root: string,
  file: string,
): Promise<{ target: string; name: string }> {
  const realRoot = await fs.realpath(root);
  const target = path.resolve(realRoot, file.replaceAll('\\', '/'));
  if (!isInside(realRoot, target)) {
    throw new ProjectFileError(`${file} is outside the project folder.`);
  }
  const name = path.relative(realRoot, target).split(path.sep).join('/');
  if (FORBIDDEN.test(name)) {
    throw new ProjectFileError(`${file} contains a character that file names cannot have.`);
  }
  // Reda does not show these folders, so the user would never see the new file.
  if (name.split('/').some((part) => part.startsWith('.') || part === 'node_modules')) {
    throw new ProjectFileError(`${file} would be in a hidden folder, where Reda cannot show it.`);
  }

  // A folder inside the project can be a link to somewhere else. Check the part of the
  // path that exists before creating anything in it.
  let existing = path.dirname(target);
  let real: string | null;
  while ((real = await fs.realpath(existing).catch(() => null)) === null) {
    existing = path.dirname(existing);
  }
  if (real !== realRoot && !isInside(realRoot, real)) {
    throw new ProjectFileError(`${file} is outside the project folder.`);
  }
  return { target, name };
}

/**
 * Returns the full path of a project file, after checking that it is inside the project.
 *
 * Links are followed first, because a link inside the folder can point outside it.
 */
export async function resolveInside(root: string, relativePath: string): Promise<string> {
  const realRoot = await fs.realpath(root);
  const realTarget = await fs.realpath(path.resolve(realRoot, relativePath)).catch(() => {
    throw new ProjectFileError(`${relativePath} does not exist anymore.`);
  });
  if (!isInside(realRoot, realTarget)) {
    throw new ProjectFileError(`${relativePath} is outside the project folder.`);
  }
  if (!isTextFile(realTarget)) {
    throw new ProjectFileError(`${relativePath} is not a LaTeX file.`);
  }
  return realTarget;
}

/** Lists the LaTeX files in a folder, sorted by name; see findFiles. */
export async function listProjectFiles(root: string): Promise<string[]> {
  return (await findFiles(root, isTextFile)).files;
}

/**
 * Finds the files in a folder whose name is accepted, sorted by name.
 *
 * Paths are relative to the folder and use "/" on every system. `complete` is false when
 * there were more files than Reda looks at.
 */
export async function findFiles(
  root: string,
  accept: (name: string) => boolean,
): Promise<{ files: string[]; complete: boolean }> {
  const found: string[] = [];
  let complete = true;

  async function search(folder: string, prefix: string, depth: number): Promise<void> {
    // A folder without permission is skipped instead of stopping the whole search.
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (found.length >= MAX_FILES) {
        complete = false;
        return;
      }
      // Hidden folders hold build output and Git data, node_modules holds libraries.
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) {
          await search(path.join(folder, entry.name), `${prefix}${entry.name}/`, depth + 1);
        }
      } else if (entry.isFile() && accept(entry.name)) {
        found.push(prefix + entry.name);
      }
    }
  }

  await search(root, '', 0);
  return { files: found.sort((a, b) => a.localeCompare(b)), complete };
}

/** How a file is stored, so that saving changes nothing the user did not edit. */
export interface TextFormat {
  /** Windows files often end lines with CR LF, Linux files with LF. */
  lineEnding: '\r\n' | '\n';
  /** Some Windows programs put an invisible mark at the start of a file. */
  byteOrderMark: boolean;
}

/** Reads a text file. The returned text always uses LF, the editor's own line ending. */
export async function readTextFile(file: string): Promise<{ text: string; format: TextFormat }> {
  return decodeText(await fs.readFile(file), path.basename(file));
}

/**
 * Turns the contents of a file into text for the editor; see readTextFile.
 *
 * @param name Name of the file, for the message when it is not UTF-8.
 */
export function decodeText(bytes: Uint8Array, name: string): { text: string; format: TextFormat } {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    // Opening it anyway would replace the unreadable letters, and saving would then
    // destroy them.
    throw new ProjectFileError(
      `${name} is not saved as UTF-8, so Reda cannot edit it safely. Convert it to UTF-8 in another editor first.`,
    );
  }
  const byteOrderMark = text.startsWith('\uFEFF');
  return {
    text: text.slice(byteOrderMark ? 1 : 0).replaceAll('\r\n', '\n'),
    format: { lineEnding: text.includes('\r\n') ? '\r\n' : '\n', byteOrderMark },
  };
}

/** Converts text from the editor back to the way the file was stored. */
export function encodeText(text: string, format: TextFormat): string {
  const body = format.lineEnding === '\n' ? text : text.replaceAll('\n', '\r\n');
  return (format.byteOrderMark ? '\uFEFF' : '') + body;
}
