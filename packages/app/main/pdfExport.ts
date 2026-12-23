/**
 * Saves the PDF of a document where the user wants it.
 *
 * Reda makes the PDF in a hidden folder. This copies it, and remembers the place, so that the
 * next click updates the same file.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { dialog, shell, type BrowserWindow } from 'electron';
import { fileNameFor, ProjectFileError } from '@reda/core';
import type { BuiltPdf } from './projectSession.ts';
import { readSettings, updateSettings } from './settings.ts';

const isThere = (file: string) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

/** Asks whether to save a PDF that is older than the text. */
async function confirmOutdated(window: BrowserWindow): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: 'This PDF is older than your text.',
    detail:
      'The last compile found errors, so the PDF does not contain your newest changes. Fix the errors first to save a current one.',
    buttons: ['Cancel', 'Save the older PDF'],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}

/**
 * Saves a PDF.
 *
 * @param chooseAgain Ask for the place, also when there is one already.
 * @returns The name of the saved file, or null if the user cancels.
 */
export async function savePdf(
  window: BrowserWindow,
  pdf: BuiltPdf,
  chooseAgain: boolean,
): Promise<string | null> {
  if (pdf.isOutdated && !(await confirmOutdated(window))) return null;

  const known = (await readSettings()).savedPdfs[pdf.document];
  let target = known;
  // The folder may be on a disk that is not connected now.
  if (!target || chooseAgain || !(await isThere(path.dirname(target)))) {
    const own = path.basename(pdf.document, path.extname(pdf.document));
    const choice = await dialog.showSaveDialog(window, {
      title: 'Save PDF',
      defaultPath:
        known ?? path.join(path.dirname(pdf.document), `${fileNameFor(pdf.title ?? '', own)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (choice.canceled || !choice.filePath) return null;
    target = choice.filePath;
  }

  try {
    await fs.writeFile(target, pdf.data);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    // Some PDF readers do not let other programs change a file that they show.
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      throw new ProjectFileError(
        `${path.basename(target)} could not be saved. Close it in other programs, or choose another place.`,
      );
    }
    throw error;
  }
  const saved = target;
  await updateSettings(({ savedPdfs }) => {
    // Added again at the end, because the oldest ones are forgotten first.
    const others = Object.entries(savedPdfs).filter(([document]) => document !== pdf.document);
    return { savedPdfs: { ...Object.fromEntries(others), [pdf.document]: saved } };
  });
  return path.basename(saved);
}

/** Full path of the saved PDF of a document, or null if there is none anymore. */
async function placeOf(document: string): Promise<string | null> {
  const place = (await readSettings()).savedPdfs[document];
  return place && (await isThere(place)) ? place : null;
}

/** Returns the name of the saved PDF of a document, or null. */
export async function savedPdf(document: string): Promise<string | null> {
  const place = await placeOf(document);
  return place && path.basename(place);
}

/** Shows the saved PDF of a document in the file manager. */
export async function showSavedPdf(document: string): Promise<void> {
  const place = await placeOf(document);
  if (!place) throw new ProjectFileError('The saved PDF is not there anymore. Save it again.');
  shell.showItemInFolder(place);
}
