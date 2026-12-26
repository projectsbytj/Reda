/** Makes a PDF with the notes in its margin, without changing the document; see latex/notePages.ts. */

import fs from 'node:fs/promises';
import path from 'node:path';
import { describeLimit } from '../compiler/compileLimit.ts';
import type { CompilerAdapter } from '../compiler/compilerAdapter.ts';
import { BUILD_FOLDER } from '../compiler/tectonicAdapter.ts';
import { compileDocument, type DocumentRequest } from '../compileDocument.ts';
import { withPrintedNotes, type NoteSource } from '../latex/notePages.ts';
import { isInside, ProjectFileError, readTextFile, resolveInside } from './projectFiles.ts';
import { documentFiles, readOrNull } from './rootDocument.ts';

/** A PDF for a reader. */
export interface NotesPdf {
  data: Uint8Array;
  /** False if the notes are only listed on the last page. */
  isBesideText: boolean;
}

/**
 * Compiles a document with its notes in the margin.
 *
 * @param rootFile The main document, relative to the project folder.
 */
export async function compileWithNotes(
  compiler: CompilerAdapter,
  root: string,
  rootFile: string,
  options: Pick<DocumentRequest, 'signal' | 'onProgress' | 'timeLimitMs'> = {},
): Promise<NotesPdf> {
  const main = await resolveInside(root, rootFile);
  const realRoot = await fs.realpath(root);
  // The same names on every system, which are also printed.
  const nameOf = (file: string) =>
    path.relative(path.dirname(main), file).split(path.sep).join('/');
  // A document can name any file of the computer. Only those of the project are read.
  const read = (file: string) => (isInside(realRoot, file) ? readOrNull(file) : null);
  const sources: NoteSource[] = [];
  for (const file of documentFiles(main, read)) {
    if (read(file) === null) continue;
    const known =
      file === main ? await readTextFile(file) : await readTextFile(file).catch(() => null);
    if (known) sources.push({ file: nameOf(file), text: known.text });
  }
  const names = new Set(sources.map(({ file }) => file));
  const findSource = (candidates: readonly string[]) =>
    candidates
      .map((name) => nameOf(path.resolve(path.dirname(main), name)))
      .find((name) => names.has(name)) ?? null;

  // In code that Reda does not know, a mark can be wrong. Then the document itself is left alone.
  for (const isSimple of [false, true]) {
    const printed = withPrintedNotes(sources, findSource, isSimple);
    if (!printed || printed.count === 0) {
      throw new ProjectFileError('There are no notes in this document.');
    }
    const result = await compileDocument(compiler, {
      ...options,
      texFile: main,
      text: printed.text,
      outputFolder: path.join(BUILD_FOLDER, 'notes'),
    });
    if (result.stopped) {
      throw new ProjectFileError(
        result.stopped === 'request'
          ? 'You stopped the compile, so nothing was saved.'
          : `The PDF with notes took longer than ${describeLimit(result.stopped.limitMs)}, so nothing was saved. You can choose a longer limit in the settings.`,
      );
    }
    if (result.success) return { data: await fs.readFile(result.pdfPath), isBesideText: !isSimple };
  }
  throw new ProjectFileError(
    'The document has errors, so there is no PDF with notes yet. The list of problems shows them.',
  );
}
