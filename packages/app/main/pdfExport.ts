/**
 * Saves the PDF of a document where the user wants it.
 *
 * Reda makes the PDF in a hidden folder. This copies it, and remembers the place, so that the
 * next click updates the same file.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { dialog, shell, type BrowserWindow } from 'electron';
import { documentTitle, fileNameFor, ProjectFileError, type NotesPdf } from '@reda/core';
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
      'The last compile found errors or was stopped, so the PDF does not contain your newest changes. Look at the list of problems first to save a current one.',
    buttons: ['Cancel', 'Save the older PDF'],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}

/** Writes a file, and explains the most common problem. */
async function write(target: string, data: Uint8Array): Promise<void> {
  try {
    await fs.writeFile(target, data);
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
}

/**
 * Saves a PDF of every version of a document in one folder.
 *
 * @param document Full path of the main document.
 * @param make Makes the PDFs, or returns null if the project closes. Called after the user has chosen the folder, because it takes long.
 * @returns The names of the files, or null if the user cancels or closes the project.
 */
export async function saveVersions(
  window: BrowserWindow,
  document: string,
  make: () => Promise<{ name: string; data: Uint8Array }[] | null>,
): Promise<string[] | null> {
  const choice = await dialog.showOpenDialog(window, {
    title: 'Choose a folder for the versions',
    defaultPath: path.dirname(document),
    buttonLabel: 'Save here',
    properties: ['openDirectory', 'createDirectory'],
  });
  const folder = choice.filePaths[0];
  if (choice.canceled || !folder) return null;
  const own = path.basename(document, path.extname(document));
  const title = documentTitle(await fs.readFile(document, 'utf8'));
  const made = await make();
  if (!made) return null;
  const files = made.map(({ name, data }) => ({
    name: `${fileNameFor(title ?? '', own)} - ${name}.pdf`,
    data,
  }));

  const checks = await Promise.all(files.map(({ name }) => isThere(path.join(folder, name))));
  const old = files.filter((_, index) => checks[index]);
  if (old.length > 0) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      message: 'Replace the files that are there already?',
      detail: old.map(({ name }) => name).join('\n'),
      buttons: ['Cancel', 'Replace'],
      defaultId: 1,
      cancelId: 0,
    });
    if (response !== 1) return null;
  }
  for (const { name, data } of files) await write(path.join(folder, name), data);
  return files.map(({ name }) => name);
}

/**
 * Saves a PDF with the notes in its margin. The place is asked for every time, and is not the one
 * of the normal PDF, so that the notes never reach a reader by accident.
 *
 * @param document Full path of the main document.
 * @param make Makes the PDF, or returns null if the project closes. Called after the user has
 *   chosen the place, because it takes a moment.
 * @returns Null if the user cancels or closes the project.
 */
export async function saveNotesPdf(
  window: BrowserWindow,
  document: string,
  make: () => Promise<NotesPdf | null>,
): Promise<{ name: string; isBesideText: boolean } | null> {
  const own = path.basename(document, path.extname(document));
  const title = documentTitle(await fs.readFile(document, 'utf8'));
  const choice = await dialog.showSaveDialog(window, {
    title: 'Save PDF with notes',
    defaultPath: path.join(
      path.dirname(document),
      `${fileNameFor(title ?? '', own)} - with notes.pdf`,
    ),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (choice.canceled || !choice.filePath) return null;
  const made = await make();
  if (!made) return null;
  await write(choice.filePath, made.data);
  return { name: path.basename(choice.filePath), isBesideText: made.isBesideText };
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

  await write(target, pdf.data);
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
