/**
 * The project folder that is open now: reading, saving and compiling its files.
 *
 * This file connects the window to @reda/core and translates between full paths, which
 * core uses, and paths relative to the project, which the interface uses.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  compileProjectFile,
  listDocuments,
  listProjectFiles,
  ProjectFileError,
  relativeToProject,
  resolveInside,
  TrackedFiles,
  watchProject,
  type CompilerAdapter,
  type CompileProgress,
  type SaveResult,
} from '@reda/core';
import type { CompileReport, Project, ProjectChange } from '../shared/api.ts';

/** One open project folder. */
export class ProjectSession {
  readonly #root: string;
  readonly #compiler: CompilerAdapter;
  /** Full paths of the opened files. They were checked then, and may be deleted since. */
  readonly #opened = new Map<string, string>();
  readonly #tracked = new TrackedFiles();
  #stopWatching: (() => void) | undefined;
  readonly #stop = new AbortController();

  private constructor(root: string, compiler: CompilerAdapter) {
    this.#root = root;
    this.#compiler = compiler;
  }

  /** Opens a folder. Throws if it does not exist. */
  static open(folder: string, compiler: CompilerAdapter): ProjectSession {
    // realpath, so that comparing paths works even if the folder was opened by a link.
    return new ProjectSession(fs.realpathSync.native(folder), compiler);
  }

  /** Full path of the project folder. */
  get folder(): string {
    return this.#root;
  }

  /** Describes the project for the interface. */
  async describe(): Promise<Project> {
    const { files, startFile } = await listDocuments(this.#root);
    return { name: path.basename(this.#root), files, startFile };
  }

  /** Reads a file for the editor. */
  async readFile(file: string): Promise<string> {
    const fullPath = await resolveInside(this.#root, file);
    const text = await this.#tracked.read(fullPath);
    this.#opened.set(file, fullPath);
    return text;
  }

  /** Saves a file that was opened before; see TrackedFiles.save. */
  async saveFile(file: string, text: string, overwrite: boolean): Promise<SaveResult> {
    return this.#tracked.save(this.#openedPath(file), text, overwrite);
  }

  /** Returns the new text if another program changed an opened file. */
  async changedText(file: string): Promise<string | null> {
    return this.#tracked.changedText(this.#openedPath(file));
  }

  /** Records that the editor now shows the other program's version. */
  async acceptChange(file: string, text: string): Promise<void> {
    this.#tracked.accept(this.#openedPath(file), text);
  }

  /** Reports changes in the folder until the project is closed. */
  watch(onChange: (change: ProjectChange) => void): void {
    this.#stopWatching = watchProject(this.#root, (changed) => {
      listProjectFiles(this.#root).then(
        (files) =>
          onChange({ files, changed: changed.map((file) => relativeToProject(this.#root, file)) }),
        (error: unknown) => console.error('Listing the project files', error),
      );
    });
  }

  /** Compiles the main document that a file belongs to. */
  async compile(
    file: string,
    onProgress: (progress: CompileProgress) => void,
  ): Promise<CompileReport> {
    const result = await compileProjectFile(this.#compiler, this.#root, file, {
      onProgress,
      signal: this.#stop.signal,
    });
    return {
      rootFile: result.rootFile,
      success: result.success,
      diagnostics: result.diagnostics,
      // A failed compile leaves the previous PDF in place, so this is the last good one.
      pdf: await fs.promises.readFile(result.pdfPath).catch(() => null),
      durationMs: result.durationMs,
      offline: result.offline,
    };
  }

  /** Stops a running compile, because the project or the app is being closed. */
  close(): void {
    this.#stopWatching?.();
    this.#stop.abort();
  }

  /** Returns the full path of a file that was opened before. */
  #openedPath(file: string): string {
    const fullPath = this.#opened.get(file);
    if (!fullPath) throw new ProjectFileError(`${file} is not open.`);
    return fullPath;
  }
}
