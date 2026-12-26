/**
 * Lists the files of a project for its second copy. Unlike the file list of the editor, this one
 * has every kind of file, because a copy that silently lacks some would be a bad surprise.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { ProjectFileError } from '../project/projectFiles.ts';
import { codeOf } from './copyFolder.ts';

/** Things that a program makes again by itself, or that are too special to copy, in lower case. */
const SKIPPED = new Set([
  '.build',
  '.reda',
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
]);
/** Someone who opens a whole disk does not want to copy it. */
const MAX_FILES = 10_000;
const MAX_GIGABYTES = 10;
const MAX_DEPTH = 50;

/** Size and time of a file, which show whether it has changed. */
export interface FileState {
  size: number;
  mtimeMs: number;
}

/** Everything in a folder. Paths are relative to it and use "/". */
export interface Entries {
  files: Map<string, FileState>;
  /** Links and other special things. They are never followed. */
  links: string[];
  /** Folders that could not be read. What is in them is unknown. */
  unreadable: string[];
}

/** True for a file or folder that is not part of a second copy. "~$" is a lock of Word. */
const isSkipped = (name: string) => SKIPPED.has(name.toLowerCase()) || name.startsWith('~$');

/** Lists all files in a folder and its subfolders, sorted by name. Throws if it is not there. */
export async function listEntries(root: string, signal?: AbortSignal): Promise<Entries> {
  const entries: Entries = { files: new Map(), links: [], unreadable: [] };
  let bytes = 0;

  async function search(folder: string, depth: number): Promise<void> {
    let names: string[];
    try {
      names = await fs.readdir(path.join(root, folder));
    } catch (error) {
      if (folder === '') throw error;
      if (codeOf(error) !== 'ENOENT') entries.unreadable.push(folder);
      return;
    }
    for (const name of names.sort()) {
      signal?.throwIfAborted();
      if (isSkipped(name)) continue;
      const file = folder === '' ? name : `${folder}/${name}`;
      let stats;
      try {
        stats = await fs.lstat(path.join(root, file));
      } catch (error) {
        if (codeOf(error) !== 'ENOENT') entries.unreadable.push(file);
        continue;
      }
      if (stats.isDirectory()) {
        if (depth < MAX_DEPTH) await search(file, depth + 1);
        else entries.unreadable.push(file);
      } else if (stats.isFile()) {
        entries.files.set(file, { size: stats.size, mtimeMs: stats.mtimeMs });
        bytes += stats.size;
        if (entries.files.size > MAX_FILES || bytes > MAX_GIGABYTES * 1024 ** 3) {
          throw new ProjectFileError(
            `This folder has more than ${MAX_FILES} files or ${MAX_GIGABYTES} GB, which is too much for a second copy. Open the folder of one document instead.`,
          );
        }
      } else entries.links.push(file);
    }
  }

  await search('', 0);
  return entries;
}
