/**
 * Connects the second copies of projects with the window: the dialogs for choosing folders and
 * the news about the last copy. The copying itself is in @reda/core.
 *
 * The interface never sends a path. It asks for a dialog, or names a copy by an id of a list
 * that it got before.
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import {
  listCopies,
  ProjectFileError,
  restoreCopy,
  SecondCopies,
  type FoundCopies,
  type SecondCopyState,
} from '@reda/core';
import { IpcChannel } from '../shared/api.ts';

/** How many files are named in a message. */
const MAX_NAMED = 5;

let copies: SecondCopies | null = null;
/** The folders of the copies that the interface knows, by their id. */
const listed = new Map<string, string>();

/** Returns the one object that makes all copies, so that two never write at the same time. */
export function secondCopies(): SecondCopies {
  copies ??= new SecondCopies(path.join(app.getPath('userData'), 'second-copies.json'), {
    onChange: () => void showState(),
  });
  return copies;
}

async function showState(): Promise<void> {
  const state: SecondCopyState = await secondCopies().state();
  for (const { webContents } of BrowserWindow.getAllWindows()) {
    if (!webContents.isDestroyed()) webContents.send(IpcChannel.secondCopyState, state);
  }
}

/** Shows the system's dialog for a folder. Returns null if the user cancels. */
async function askForFolder(
  window: BrowserWindow,
  title: string,
  options: Electron.OpenDialogOptions = {},
): Promise<string | null> {
  const choice = await dialog.showOpenDialog(window, {
    title,
    properties: ['openDirectory', 'createDirectory'],
    ...options,
  });
  return choice.canceled ? null : (choice.filePaths[0] ?? null);
}

/** Lets the user choose the folder for all second copies. Returns false if they cancel. */
export async function chooseCopyFolder(window: BrowserWindow): Promise<boolean> {
  const current = await secondCopies().place();
  const folder = await askForFolder(window, 'Where should the second copies go?', {
    ...(current && { defaultPath: current }),
  });
  if (!folder) return false;
  await secondCopies().choose(folder);
  return true;
}

/** Lists the projects in a folder with copies, and remembers where they are. */
async function describeCopies(folder: string): Promise<FoundCopies> {
  const found = await listCopies(folder);
  listed.clear();
  return {
    folder,
    copies: found.map(({ folder: copy, name, computer, lastCopy, isComplete }) => {
      const id = createHash('sha256').update(copy).digest('hex').slice(0, 16);
      listed.set(id, copy);
      return { id, name, computer, lastCopy, isComplete };
    }),
  };
}

/** Lists the projects in the folder of the settings, or returns null if there is none. */
export async function findCopies(): Promise<FoundCopies | null> {
  const folder = await secondCopies().place();
  return folder === null ? null : describeCopies(folder);
}

/** Lets the user choose another folder with copies, for example on a new computer. */
export async function findCopiesElsewhere(window: BrowserWindow): Promise<FoundCopies | null> {
  const folder = await askForFolder(window, 'Choose the folder with the second copies', {
    properties: ['openDirectory'],
  });
  return folder === null ? null : describeCopies(folder);
}

/** What came back, for the interface to open. */
export interface BroughtBack {
  /** Full path of the new folder. */
  folder: string;
  /** What the user should know about it, or null. */
  notice: string | null;
}

/** Lets the user choose a place, and brings a project back into a new folder there. */
export async function bringBack(window: BrowserWindow, id: string): Promise<BroughtBack | null> {
  const copy = listed.get(id);
  if (!copy) throw new ProjectFileError('This second copy is not in the list anymore.');
  const parent = await askForFolder(window, 'Where should the folder of the project go?', {
    defaultPath: app.getPath('documents'),
  });
  if (!parent) return null;
  const { folder, leftOut } = await restoreCopy(copy, parent);
  const named = leftOut.slice(0, MAX_NAMED).map(({ file, reason }) => `${file}: ${reason}`);
  if (leftOut.length > MAX_NAMED) named.push(`And ${leftOut.length - MAX_NAMED} more.`);
  return {
    folder,
    notice: named.length > 0 ? `Not everything could be brought back. ${named.join(' ')}` : null,
  };
}
