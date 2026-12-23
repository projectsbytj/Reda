/**
 * The project folder that is open now: reading, saving and compiling its files.
 *
 * This file connects the window to @reda/core and translates between full paths, which
 * core uses, and paths relative to the project, which the interface uses.
 */

import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';
import {
  addCitation,
  BUILD_FOLDER,
  compileProjectFile,
  documentTitle,
  listDocuments,
  listProjectFiles,
  ProjectFileError,
  readImage,
  readSyncTex,
  relativeToProject,
  resolveInside,
  saveImage,
  TrackedFiles,
  watchProject,
  type AddedCitation,
  type CompilerAdapter,
  type CompileProgress,
  type ImageResult,
  type PdfArea,
  type SaveResult,
  type SourceLine,
  type SyncTex,
} from '@reda/core';
import type { CompileReport, Project, ProjectChange } from '../shared/api.ts';

/** The PDF that Reda made of a main document. */
export interface BuiltPdf {
  /** Full path of the main document. */
  document: string;
  data: Uint8Array;
  /** True when the last compile failed, so that the PDF is older than the text. */
  isOutdated: boolean;
  /** Title of the document, or null. */
  title: string | null;
}

/** One open project folder. */
export class ProjectSession {
  readonly #root: string;
  readonly #compiler: CompilerAdapter;
  /** Full paths of the opened files. They were checked then, and may be deleted since. */
  readonly #opened = new Map<string, string>();
  readonly #tracked = new TrackedFiles();
  /** The link between PDF and source for each main document that has a PDF on screen. */
  readonly #syncTex = new Map<string, SyncTex | null>();
  /** Main documents whose last compile failed, so that their PDF is older than the text. */
  readonly #outdated = new Set<string>();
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

  /** Full path of a project file. It is only used as a name, never to read the file. */
  fullPath(file: string): string {
    return path.join(this.#root, file);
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

  /** Saves an image for the document that a file belongs to; see saveImage in core. */
  async saveImage(file: string, name: string, data: Uint8Array): Promise<string> {
    return saveImage(this.#root, file, name, data);
  }

  /** Reads an image that a file shows; see readImage in core. */
  async readImage(file: string, image: string): Promise<ImageResult> {
    return readImage(this.#root, file, image);
  }

  /** Adds a source to the references of a document; see addCitation in core. */
  async addCitation(file: string, doi: string): Promise<AddedCitation> {
    // Electron's own fetch uses the proxy settings of the computer, unlike that of Node.js.
    return addCitation(this.#root, file, doi, (url, options) => net.fetch(url, options));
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
    // Read now, because the files change with the next compile. After a failed one, the
    // data of the last good PDF stays.
    if (result.success || !this.#syncTex.has(result.rootFile)) {
      const folder = path.dirname(path.join(this.#root, result.rootFile));
      this.#syncTex.set(result.rootFile, await readSyncTex(result.pdfPath, folder));
    }
    if (result.success) this.#outdated.delete(result.rootFile);
    else this.#outdated.add(result.rootFile);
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

  /** Returns the newest PDF of a main document, with what is needed to save it. */
  async pdfOf(rootFile: string): Promise<BuiltPdf> {
    const document = await resolveInside(this.#root, rootFile);
    const name = path.basename(document, path.extname(document));
    const file = path.join(path.dirname(document), BUILD_FOLDER, `${name}.pdf`);
    const data = await fs.promises.readFile(file).catch(() => {
      throw new ProjectFileError('There is no PDF yet. Fix the errors in the list first.');
    });
    return {
      document,
      data,
      isOutdated: this.#outdated.has(rootFile),
      title: documentTitle(await fs.promises.readFile(document, 'utf8')),
    };
  }

  /** Finds the source line of a place in a PDF; null if it does not come from the project. */
  async sourceAt(rootFile: string, page: number, x: number, y: number): Promise<SourceLine | null> {
    const found = this.#syncTex
      .get(rootFile)
      ?.sourceAt(page, x, y, (file) => this.#isProjectFile(file));
    return found ? { file: relativeToProject(this.#root, found.file), line: found.line } : null;
  }

  /** Finds where a source line is in a PDF. */
  async pdfAreaOf(rootFile: string, file: string, line: number): Promise<PdfArea | null> {
    return this.#syncTex.get(rootFile)?.areaOf(path.join(this.#root, file), line) ?? null;
  }

  /** Stops a running compile, because the project or the app is being closed. */
  close(): void {
    this.#stopWatching?.();
    this.#stop.abort();
  }

  /** Tells the user's files from those of LaTeX and those that a compile creates. */
  #isProjectFile(file: string): boolean {
    const relative = path.relative(this.#root, file);
    const [first] = relative.split(path.sep);
    return !path.isAbsolute(relative) && first !== '..' && first !== BUILD_FOLDER;
  }

  /** Returns the full path of a file that was opened before. */
  #openedPath(file: string): string {
    const fullPath = this.#opened.get(file);
    if (!fullPath) throw new ProjectFileError(`${file} is not open.`);
    return fullPath;
  }
}
