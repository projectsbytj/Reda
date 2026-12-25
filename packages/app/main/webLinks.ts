/**
 * Opens a web link of a PDF in the user's own browser or mail program.
 */

import { shell } from 'electron';
import { ProjectFileError, webAddress } from '@reda/core';

/**
 * Opens an address that the user has agreed to.
 *
 * It is checked here again: the interface shows documents from others, and the system would
 * start a program for some kinds of address.
 */
export async function openWebLink(address: string): Promise<void> {
  const allowed = webAddress(address);
  if (!allowed) throw new ProjectFileError('Reda only opens web and mail addresses.');
  try {
    await shell.openExternal(allowed);
  } catch {
    throw new ProjectFileError('The computer has no program that opens this address.');
  }
}
