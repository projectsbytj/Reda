/**
 * Creates the folder of a new document, and keeps templates of the user.
 *
 * Nothing that exists is ever replaced: a second document with the same title gets a
 * folder with a number.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { type DocumentDetails, fileNameFor, fillTemplate } from '../latex/documentTitle.ts';
import { isInside, listProjectFiles, ProjectFileError, readTextFile } from './projectFiles.ts';
import { chooseStartFile, isMainDocument, readOrNull } from './rootDocument.ts';

/** A template is copied for every document, so a folder full of videos would be a mistake. */
const MAX_TEMPLATE_BYTES = 50 * 1024 * 1024;
const MAX_TEMPLATE_FILES = 500;

/** Where the contents of a new document come from. */
export type TemplateSource =
  /** The text of a built-in template. */
  | { text: string }
  /** Full path of a folder with a template of the user. */
  | { folder: string };

/** Creates a folder that did not exist before, with a number if the name is taken. */
export async function createFolder(parent: string, name: string): Promise<string> {
  for (let number = 1; ; number++) {
    const folder = path.join(parent, number === 1 ? name : `${name} ${number}`);
    try {
      await fs.mkdir(folder);
      return folder;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'EEXIST') continue;
      if (code === 'ENOENT') {
        throw new ProjectFileError(`${parent} does not exist anymore. Choose another place.`);
      }
      if (code === 'EACCES' || code === 'EPERM') {
        throw new ProjectFileError(`Reda may not write in ${parent}. Choose another place.`);
      }
      throw error;
    }
  }
}

/**
 * Creates a document in a folder of its own.
 *
 * @param parent Full path of the folder that gets the new one.
 * @returns Full path of the new folder.
 */
export async function createDocument(
  parent: string,
  template: TemplateSource,
  details: DocumentDetails,
): Promise<string> {
  const folder = await createFolder(parent, fileNameFor(details.title, 'New document'));
  try {
    if ('text' in template) {
      await fs.writeFile(path.join(folder, 'main.tex'), fillTemplate(template.text, details));
      return folder;
    }
    await copyTemplate(template.folder, folder);
    const main = await mainFileOf(folder);
    if (main) {
      const { text } = await readTextFile(main);
      await fs.writeFile(main, fillTemplate(text, details));
    }
    return folder;
  } catch (error) {
    // Only what this call has made a moment ago, so nothing of the user can be in it.
    await fs.rm(folder, { recursive: true, force: true });
    throw error;
  }
}

/** Returns the full path of the main document in a folder, or null. */
async function mainFileOf(folder: string): Promise<string | null> {
  const files = (await listProjectFiles(folder)).map((file) => path.join(folder, file));
  const start = chooseStartFile(files, readOrNull);
  return start && isMainDocument(readOrNull(start) ?? '') ? start : null;
}

/** Copies the files of a template, without hidden folders such as .build and .git. */
async function copyTemplate(from: string, to: string): Promise<void> {
  let files = 0;
  let bytes = 0;

  async function copy(source: string, target: string): Promise<void> {
    for (const entry of await fs.readdir(source, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const file = path.join(source, entry.name);
      const copied = path.join(target, entry.name);
      if (entry.isDirectory()) {
        await fs.mkdir(copied);
        await copy(file, copied);
      } else if (entry.isFile()) {
        // Links are left out, because they can lead to files outside the folder.
        files++;
        bytes += (await fs.stat(file)).size;
        if (files > MAX_TEMPLATE_FILES || bytes > MAX_TEMPLATE_BYTES) {
          throw new ProjectFileError(
            `This folder is too large for a template. It may have ${MAX_TEMPLATE_FILES} files and ${MAX_TEMPLATE_BYTES / 1024 / 1024} MB.`,
          );
        }
        await fs.copyFile(file, copied);
      }
    }
  }

  await copy(from, to);
}

/**
 * Keeps a copy of a folder as a template.
 *
 * @param templates Full path of the folder with all templates of the user.
 * @returns The name of the template.
 */
export async function addTemplate(templates: string, source: string): Promise<string> {
  if (isInside(source, templates)) {
    throw new ProjectFileError(
      'This folder cannot be a template. Choose the folder of a document.',
    );
  }
  if (!(await mainFileOf(source))) {
    throw new ProjectFileError(
      `${path.basename(source)} has no complete LaTeX document, so it cannot be a template.`,
    );
  }
  await fs.mkdir(templates, { recursive: true });
  const folder = await createFolder(templates, fileNameFor(path.basename(source), 'Template'));
  try {
    await copyTemplate(source, folder);
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true });
    throw error;
  }
  return path.basename(folder);
}

/** Lists the names of the user's templates. */
export async function listTemplates(templates: string): Promise<string[]> {
  const entries = await fs.readdir(templates, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b));
}
