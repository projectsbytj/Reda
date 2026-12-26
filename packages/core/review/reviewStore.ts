/**
 * Keeps the changes by an AI assistant that the user has not decided about, in the file
 * .reda/ai-changes.json of the project. So they survive when Reda is closed.
 *
 * The MCP server adds changes, and the app removes them once the user has decided.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prepareRedaFolder, REDA_FOLDER } from '../project/hiddenFolder.ts';
import {
  encodeText,
  ProjectFileError,
  readTextFile,
  resolveInside,
} from '../project/projectFiles.ts';
import { withLock } from '../project/withLock.ts';
import type { Range } from '../latex/scanLatex.ts';
import {
  addEdit,
  findChanges,
  followEdit,
  undoChanges,
  type AiChange,
  type ReviewedFile,
} from './aiChange.ts';

const FILE_NAME = 'ai-changes.json';
const BUSY = 'Another program is changing this project. Try again in a moment.';

const isText = (value: unknown): value is string => typeof value === 'string';

/** Checks what is in the file, which can come from someone else together with the project. */
function readFiles(stored: unknown): ReviewedFile[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry: unknown): ReviewedFile[] => {
    const { file, isNew, changes } = Object(entry) as Record<string, unknown>;
    if (!isText(file)) return [];
    const list = (Array.isArray(changes) ? changes : []).filter(isChange);
    return [{ file, isNew: isNew === true, changes: list }];
  });
}

/** Checks one change, also when it comes from the interface. */
export function isChange(value: unknown): value is AiChange {
  const { id, from, oldText, newText, before, after } = Object(value) as Record<string, unknown>;
  const hasTexts = [id, oldText, newText, before, after].every(isText);
  return hasTexts && typeof from === 'number' && Number.isInteger(from) && from >= 0;
}

/** The changes of one project. */
export class ReviewStore {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  /** Lists the files with changes, at their places in the files of now. */
  async list(): Promise<ReviewedFile[]> {
    const files: ReviewedFile[] = [];
    for (const entry of await this.#read()) {
      const text = await this.#textOf(entry.file);
      if (text === null) continue;
      const changes = entry.isNew ? [] : findChanges(text, entry.changes);
      if (entry.isNew || changes.length > 0) files.push({ ...entry, changes });
    }
    return files;
  }

  /**
   * Remembers an edit. Call it before the file is written, so that the app finds the change as
   * soon as it notices the new text.
   *
   * @param text The text before the edit.
   */
  async addEdit(file: string, text: string, edit: Range & { insert: string }): Promise<void> {
    await this.#update((files) => {
      const known = files.find((entry) => entry.file === file);
      // The complete file is one change already.
      if (known?.isNew) return files;
      const old = findChanges(text, known?.changes ?? []);
      const changes = addEdit(text, old, edit, randomUUID);
      return [...files.filter((entry) => entry !== known), { file, isNew: false, changes }];
    });
  }

  /**
   * Keeps the changes of a file at their places when something else in it changes that the user
   * does not have to decide about, such as an answer to a note. Call it like addEdit.
   */
  async follow(file: string, text: string, edit: Range & { insert: string }): Promise<void> {
    // Without a waiting change, not even the hidden folder is needed.
    if (!(await this.#read()).some((entry) => entry.file === file)) return;
    await this.#update((files) =>
      files.map((entry) =>
        entry.file === file
          ? { ...entry, changes: followEdit(text, findChanges(text, entry.changes), edit) }
          : entry,
      ),
    );
  }

  /** Remembers a file that the assistant has created. */
  async addFile(file: string): Promise<void> {
    await this.#update((files) => [
      ...files.filter((entry) => entry.file !== file),
      { file, isNew: true, changes: [] },
    ]);
  }

  /**
   * Saves what the user has decided about a file.
   *
   * @param known Ids of the changes that the app knew. The assistant can have added others.
   * @param changes The ones that are left, at their new places.
   */
  async decide(file: string, known: readonly string[], changes: AiChange[]): Promise<void> {
    await this.#update((files) => {
      const entry = files.find((other) => other.file === file);
      if (entry?.isNew) return files;
      // A change can also come back, when the user undoes their decision.
      const unknown = (entry?.changes ?? []).filter(({ id }) => !known.includes(id));
      return [
        ...files.filter((other) => other !== entry),
        { file, isNew: false, changes: [...changes, ...unknown] },
      ];
    });
  }

  /** Forgets all changes of some files, or of all of them. The files stay as they are. */
  async keep(kept?: readonly string[]): Promise<void> {
    await this.#update((files) => files.filter(({ file }) => kept && !kept.includes(file)));
  }

  /** Keeps the changes of a file with it when it gets another name. */
  async rename(from: string, to: string): Promise<void> {
    // Without a waiting change, not even the hidden folder is needed.
    if ((await this.#read()).length === 0) return;
    await this.#update((files) =>
      files
        .filter(({ file }) => file !== to)
        .map((entry) => (entry.file === from ? { ...entry, file: to } : entry)),
    );
  }

  /** Takes back all changes in a file that existed before. Files by the assistant are left out. */
  async undo(file: string): Promise<void> {
    const entry = (await this.list()).find((known) => known.file === file);
    if (!entry || entry.isNew) return;
    const fullPath = await resolveInside(this.#root, file);
    const { text, format } = await readTextFile(fullPath);
    const old = undoChanges(text, findChanges(text, entry.changes));
    await fs.writeFile(fullPath, encodeText(old, format), 'utf8');
    await this.keep([file]);
  }

  async #textOf(file: string): Promise<string | null> {
    try {
      return (await readTextFile(await resolveInside(this.#root, file))).text;
    } catch (error) {
      // Deleted, or a path that leads out of the project.
      if (error instanceof ProjectFileError) return null;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async #read(): Promise<ReviewedFile[]> {
    try {
      const text = await fs.readFile(path.join(this.#root, REDA_FOLDER, FILE_NAME), 'utf8');
      return readFiles(JSON.parse(text));
    } catch {
      // Nothing is waiting, or the file is damaged. The document itself is not affected.
      return [];
    }
  }

  async #update(change: (files: ReviewedFile[]) => ReviewedFile[]): Promise<void> {
    const folder = await prepareRedaFolder(this.#root);
    // In a project from someone else, the folder could be a link to another place.
    if ((await fs.realpath(folder)) !== path.join(await fs.realpath(this.#root), REDA_FOLDER)) {
      throw new ProjectFileError('The folder .reda is a link, so Reda cannot write in it.');
    }
    await withLock(path.join(folder, 'ai-changes.lock'), BUSY, async () => {
      const files = change(await this.#read()).filter(
        (entry) => entry.isNew || entry.changes.length > 0,
      );
      const target = path.join(folder, FILE_NAME);
      if (files.length === 0) return fs.rm(target, { force: true });
      const copy = `${target}.${process.pid}.tmp`;
      await fs.writeFile(copy, JSON.stringify(files, null, 1));
      await fs.rename(copy, target);
    });
  }
}
