/** Changes the versions of a document on the disk, and makes the PDF of each; see latex/versions.ts. */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { CompilerAdapter } from '../compiler/compilerAdapter.ts';
import { BUILD_FOLDER } from '../compiler/tectonicAdapter.ts';
import { describeLimit } from '../compiler/compileLimit.ts';
import { compileDocument, type DocumentRequest } from '../compileDocument.ts';
import { changeVersions, readVersions, type VersionChange } from '../latex/versions.ts';
import { encodeText, ProjectFileError, readTextFile, resolveInside } from './projectFiles.ts';

/**
 * Changes the versions in a main document that is not in the editor.
 *
 * @param rootFile Relative to the project folder.
 */
export async function changeDocumentVersion(
  root: string,
  rootFile: string,
  change: VersionChange,
): Promise<void> {
  const main = await resolveInside(root, rootFile);
  const { text, format } = await readTextFile(main);
  const edit = changeVersions(text, change)?.changes[0];
  if (!edit) throw new ProjectFileError('This version is not in the document anymore.');
  const changed = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  if (changed !== text) await fs.writeFile(main, encodeText(changed, format), 'utf8');
}

/** Makes a PDF of every version, without changing the document. The limit is for each of them. */
export async function compileVersions(
  compiler: CompilerAdapter,
  root: string,
  rootFile: string,
  options: Pick<DocumentRequest, 'signal' | 'onProgress' | 'timeLimitMs'> = {},
): Promise<{ name: string; data: Uint8Array }[]> {
  const main = await resolveInside(root, rootFile);
  const { text } = await readTextFile(main);
  const made: { name: string; data: Uint8Array }[] = [];
  for (const [index, name] of (readVersions(text)?.names ?? []).entries()) {
    const edit = changeVersions(text, { kind: 'show', name })!.changes[0]!;
    const result = await compileDocument(compiler, {
      ...options,
      texFile: main,
      text: text.slice(0, edit.from) + edit.insert + text.slice(edit.to),
      outputFolder: path.join(BUILD_FOLDER, 'versions', String(index + 1)),
    });
    if (result.stopped) {
      throw new ProjectFileError(
        result.stopped === 'request'
          ? 'You stopped the compile, so no version was saved.'
          : `The version ${name} took longer than ${describeLimit(result.stopped.limitMs)}, so nothing was saved. You can choose a longer limit in the settings.`,
      );
    }
    if (!result.success) {
      throw new ProjectFileError(
        `The version ${name} has errors, so nothing was saved. Show it above the PDF to see them.`,
      );
    }
    made.push({ name, data: await fs.readFile(result.pdfPath) });
  }
  return made;
}
