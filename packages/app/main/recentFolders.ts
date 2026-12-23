/**
 * The folders that were open before.
 *
 * The interface refers to them by an id. It never sends a path, so it cannot ask for a
 * folder that the user has not chosen before.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ProjectFileError } from '@reda/core';
import type { RecentFolder } from '../shared/api.ts';
import { readSettings, updateSettings } from './settings.ts';

const idOf = (folder: string) => createHash('sha256').update(folder).digest('hex').slice(0, 16);

/** Puts a folder at the start of the list. */
export async function rememberFolder(folder: string): Promise<void> {
  await updateSettings(({ recentFolders }) => ({
    lastFolder: folder,
    recentFolders: [folder, ...recentFolders.filter((other) => other !== folder)],
  }));
}

/** Lists the folders for the interface. */
export async function listRecent(): Promise<RecentFolder[]> {
  const { recentFolders } = await readSettings();
  return recentFolders.map((folder) => ({
    id: idOf(folder),
    name: path.basename(folder) || folder,
    location: path.dirname(folder),
  }));
}

/**
 * Returns the folder to open for a document: one from the list that contains it, so that a
 * chapter opens with its whole document, or else the folder it is in.
 */
export async function folderOf(file: string): Promise<string> {
  const { recentFolders } = await readSettings();
  const contains = (folder: string) => file.startsWith(folder + path.sep);
  return recentFolders.find((folder) => contains(folder)) ?? path.dirname(file);
}

/** Returns the full path of a folder in the list. One that is gone is removed from it. */
export async function findRecent(id: string): Promise<string> {
  const { recentFolders } = await readSettings();
  const folder = recentFolders.find((entry) => idOf(entry) === id);
  if (folder && fs.existsSync(folder)) return folder;
  await updateSettings((current) => ({
    recentFolders: current.recentFolders.filter((other) => other !== folder),
  }));
  throw new ProjectFileError(
    `${folder ? path.basename(folder) : 'This folder'} does not exist anymore. It may have been moved or renamed.`,
  );
}
