/**
 * Renames, copies and deletes files of a project, together with the lines that name them.
 *
 * No file is ever replaced, and a file is only moved to the recycle bin.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { removeLink, renameLink, type FileUse } from '../latex/fileLinks.ts';
import { hasOnlyValues, VALUES_FILE } from '../latex/values.ts';
import { CHANGED_MEANWHILE, changeFiles, explainFileError, type FileEdit } from './changeFiles.ts';
import { relativeToProject } from './compileProjectFile.ts';
import { findLinks, resolveOwnFile, usesOf, type LinkingFile } from './fileUses.ts';
import { ProjectFileError } from './projectFiles.ts';
import { readOrNull } from './rootDocument.ts';

/** Characters that Windows does not allow. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"|?*\u0000-\u001f]/;
/** Characters with a meaning of their own in LaTeX, and the one between names in a list. */
const FORBIDDEN_IN_LATEX = /[#%{}~$^&,]/;
/** Names that Windows keeps for devices, with any ending. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
const MAX_NAME = 120;

/** Files that an action has changed, relative to the project folder. */
export interface ChangedFiles {
  /** The file that the user asked for, with its new name. */
  file: string;
  changed: string[];
}

/** What to do with the lines that name a file. */
interface LineOptions {
  /** The lines that the user has seen. If there are others now, nothing happens. */
  seen: readonly FileUse[];
  /** Called when everything is checked, just before the first change. */
  beforeChange?: () => Promise<void>;
}

/**
 * Checks a new name for a file, and adds the ending if the user left it out.
 *
 * @param ending The ending that the file has, such as ".tex". It cannot change.
 */
export function checkFileName(typed: string, ending: string): string {
  const name = typed.trim();
  const hasEnding = name.toLowerCase().endsWith(ending.toLowerCase());
  const stem = hasEnding ? name.slice(0, -ending.length) : name;
  if (stem.trim() === '') throw new ProjectFileError('Type a name for the file.');
  if (/[/\\]/.test(name)) {
    throw new ProjectFileError('Type only a name. The file stays in its folder.');
  }
  if (/\.(?:tex|bib|sty|cls)$/i.test(stem) && !hasEnding) {
    throw new ProjectFileError(`The name must end with ${ending}, because of what is in the file.`);
  }
  const wrong = FORBIDDEN.exec(name) ?? FORBIDDEN_IN_LATEX.exec(name);
  if (wrong) {
    const shown = wrong[0] < ' ' ? 'an invisible character' : wrong[0];
    throw new ProjectFileError(
      `The name cannot contain ${shown}. Use letters, digits and hyphens.`,
    );
  }
  if (name.startsWith('.')) {
    throw new ProjectFileError('The name cannot start with a dot, because such files are hidden.');
  }
  if (/[. ]$/.test(stem)) {
    throw new ProjectFileError(`The name cannot have a dot or a space before ${ending}.`);
  }
  if (RESERVED.test(stem)) {
    throw new ProjectFileError(`Windows does not allow files with the name ${stem}.`);
  }
  if (ending.toLowerCase() === '.bib' && /\s/.test(stem)) {
    throw new ProjectFileError(
      'The name of a list of references cannot have a space, because LaTeX would not find it.',
    );
  }
  if (stem.length > MAX_NAME) {
    throw new ProjectFileError(`The name can have at most ${MAX_NAME} characters.`);
  }
  return stem + (hasEnding ? name.slice(-ending.length) : ending);
}

/** Refuses to go on if the lines are not the ones that the user has seen. */
function checkSeen(realRoot: string, linking: LinkingFile[], seen: readonly FileUse[]): void {
  const idsOf = (uses: readonly FileUse[]) =>
    JSON.stringify(uses.map(({ file, line, text }) => [file, line, text]));
  if (idsOf(usesOf(realRoot, linking)) !== idsOf(seen)) {
    throw new ProjectFileError(CHANGED_MEANWHILE);
  }
}

/**
 * Renames a file in its folder and changes every line that names it.
 *
 * Lines in a file that is not UTF-8 stay as they are; findFileUses tells the user.
 *
 * @param file Relative to the project folder.
 * @param newName Without a folder. The ending can be left out.
 */
export async function renameFile(
  root: string,
  file: string,
  newName: string,
  { seen, beforeChange }: LineOptions,
): Promise<ChangedFiles> {
  const realRoot = await fs.realpath(root);
  const source = await resolveOwnFile(realRoot, file);
  const oldName = path.basename(source);
  const name = checkFileName(newName, path.extname(source));
  const target = path.join(path.dirname(source), name);
  if (name === oldName) return { file: relativeToProject(realRoot, source), changed: [] };
  if (oldName.toLowerCase() === VALUES_FILE && hasOnlyValues(readOrNull(source) ?? '')) {
    throw new ProjectFileError(
      `Reda keeps the values of the document in ${VALUES_FILE}, so this file needs its name.`,
    );
  }
  await checkFree(path.dirname(source), name, oldName);
  const linking = await findLinks(realRoot, source);
  checkSeen(realRoot, linking, seen);

  const edits = linking.flatMap(({ file: linkingFile, links, content }): FileEdit[] => {
    if (!content) return [];
    const changes = links.map((link) => renameLink(content.text, link, oldName, name));
    // A main document can name itself in its first line.
    return [{ file: linkingFile === source ? target : linkingFile, old: content, changes }];
  });
  await beforeChange?.();
  await checkFree(path.dirname(source), name, oldName);
  try {
    // Also changes only capitals, on Windows too.
    await fs.rename(source, target);
  } catch (error) {
    throw explainFileError(error, source);
  }
  try {
    await changeFiles(edits);
  } catch (error) {
    await fs.rename(target, source);
    throw error;
  }
  const changed = [source, target, ...edits.map((edit) => edit.file)];
  return {
    file: relativeToProject(realRoot, target),
    changed: [...new Set(changed)].map((entry) => relativeToProject(realRoot, entry)),
  };
}

/**
 * Refuses a name that something in the folder has already. Names that only differ in capitals
 * count as the same, because they are the same on Windows.
 */
async function checkFree(folder: string, name: string, oldName: string): Promise<void> {
  const taken = (await fs.readdir(folder)).find(
    (entry) => entry !== oldName && entry.toLowerCase() === name.toLowerCase(),
  );
  if (taken !== undefined) {
    throw new ProjectFileError(`${taken} already exists in this folder. Choose another name.`);
  }
}

/** Copies a file next to itself. Returns the path of the copy, relative to the project. */
export async function duplicateFile(root: string, file: string): Promise<string> {
  const realRoot = await fs.realpath(root);
  const source = await resolveOwnFile(realRoot, file);
  const { dir, name, ext } = path.parse(source);
  const taken = new Set((await fs.readdir(dir)).map((entry) => entry.toLowerCase()));
  const base = name.replace(/-copy(?:-\d+)?$/, '');
  for (let number = 1; ; number++) {
    const copy = `${base}-copy${number === 1 ? '' : `-${number}`}${ext}`;
    if (taken.has(copy.toLowerCase())) continue;
    try {
      // Fails if the file exists, even if it was created a moment ago.
      await fs.copyFile(source, path.join(dir, copy), fs.constants.COPYFILE_EXCL);
      return relativeToProject(realRoot, path.join(dir, copy));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/**
 * Moves a file to the recycle bin.
 *
 * @param options.trash Moves a file there, by its full path.
 * @param options.removesLines True to remove the names of the file from the other files too.
 */
export async function deleteFile(
  root: string,
  file: string,
  {
    seen,
    beforeChange,
    trash,
    removesLines,
  }: LineOptions & { trash: (file: string) => Promise<void>; removesLines: boolean },
): Promise<ChangedFiles> {
  const realRoot = await fs.realpath(root);
  const target = await resolveOwnFile(realRoot, file);
  const linking = await findLinks(realRoot, target);
  checkSeen(realRoot, linking, seen);
  const edits = linking.flatMap(({ file: linkingFile, links, content }): FileEdit[] => {
    if (!content || !removesLines || linkingFile === target) return [];
    const changes = links.flatMap((link) => removeLink(content.text, link) ?? []);
    return changes.length > 0 ? [{ file: linkingFile, old: content, changes }] : [];
  });
  await beforeChange?.();
  // First the lines, because they can be written back if the recycle bin does not work.
  await changeFiles(edits);
  try {
    await trash(target);
  } catch (error) {
    await undoEdits(edits);
    throw new ProjectFileError(
      `${path.basename(target)} could not be moved to the recycle bin, so nothing was changed.`,
      { cause: error },
    );
  }
  const changed = [target, ...edits.map((edit) => edit.file)];
  return {
    file: relativeToProject(realRoot, target),
    changed: changed.map((entry) => relativeToProject(realRoot, entry)),
  };
}

/** Writes the old texts back after changeFiles. */
async function undoEdits(edits: readonly FileEdit[]): Promise<void> {
  for (const { file, old } of edits) {
    await fs.writeFile(file, (old.hasByteOrderMark ? '\uFEFF' : '') + old.text, 'utf8');
  }
}
