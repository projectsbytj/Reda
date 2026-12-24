/**
 * Changes the file with the values of a report; see latex/values.ts.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  changeValues,
  hasOnlyValues,
  includeValues,
  usesValues,
  VALUES_FILE,
  type ValueChange,
} from '../latex/values.ts';
import { relativeToProject } from './compileProjectFile.ts';
import {
  encodeText,
  isInside,
  ProjectFileError,
  readTextFile,
  resolveInside,
} from './projectFiles.ts';
import { documentFiles, mainDocumentOf, readOrNull } from './rootDocument.ts';

/**
 * Changes one value, and creates the file for the first one.
 *
 * @param root Project folder.
 * @param openFile The file in the editor, relative to the project folder.
 * @returns True if the open file is the main document and must still read the values. Reda
 *   changes that text in the editor, so that it can be undone. Another file is changed here.
 */
export async function changeValue(
  root: string,
  openFile: string,
  change: ValueChange,
): Promise<{ mustInclude: boolean }> {
  const realRoot = await fs.realpath(root);
  const document = await resolveInside(realRoot, openFile);
  const main = await mainDocumentOf(realRoot, openFile);
  const read = (file: string) => (isInside(realRoot, file) ? readOrNull(file) : null);
  const isIncluded = usesValues(documentFiles(main, read).map((file) => read(file) ?? ''));

  const valuesFile = path.join(path.dirname(main), VALUES_FILE);
  const exists = await fs.stat(valuesFile).then(
    () => true,
    () => false,
  );
  // The check follows links, so a link to a place outside the project is refused.
  const old = exists
    ? await readTextFile(await resolveInside(realRoot, relativeToProject(realRoot, valuesFile)))
    : { text: '', format: { lineEnding: '\n', byteOrderMark: false } as const };
  if (!isIncluded && !hasOnlyValues(old.text)) {
    throw new ProjectFileError(
      `This project has a file ${VALUES_FILE} for something else. Rename it, and try again.`,
    );
  }
  const text = changeValues(old.text, change);
  if (text !== old.text) await fs.writeFile(valuesFile, encodeText(text, old.format), 'utf8');

  if (isIncluded || change.kind === 'remove') return { mustInclude: false };
  if (main === document) return { mustInclude: true };
  const { text: mainText, format } = await readTextFile(main);
  const edit = includeValues(mainText)?.changes[0];
  if (edit) {
    const changed = mainText.slice(0, edit.from) + edit.insert + mainText.slice(edit.to);
    await fs.writeFile(main, encodeText(changed, format), 'utf8');
  }
  return { mustInclude: false };
}
