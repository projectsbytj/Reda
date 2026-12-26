/**
 * The project folder that is open now: reading, saving and compiling its files.
 *
 * This file connects the window to @reda/core and translates between full paths, which
 * core uses, and paths relative to the project, which the interface uses.
 */

import fs from 'node:fs';
import path from 'node:path';
import { net, shell } from 'electron';
import {
  addChapter,
  addCitation,
  addCodeFile,
  addDataFile,
  changeDocumentVersion,
  compileVersions,
  compileWithNotes,
  type NotesPdf,
  readCodeFile,
  readDataFile,
  resolveCodeFile,
  changeValue,
  BUILD_FOLDER,
  compileProjectFile,
  deleteFile,
  describeDocument,
  documentTitle,
  duplicateFile,
  findFileUses,
  History,
  listDocuments,
  listProjectFiles,
  planChapter,
  ProjectFileError,
  readImage,
  readSyncTex,
  relativeToProject,
  renameFile,
  replaceInFiles,
  resolveInside,
  resolveOwnFile,
  ReviewStore,
  saveImage,
  searchFiles,
  TrackedFiles,
  VersionTimer,
  watchProject,
  type AddedCitation,
  type AddedCode,
  type CodeResult,
  type ChangedFiles,
  type ChapterPlace,
  type ChapterPlan,
  type CompilerAdapter,
  type CompileProgress,
  type DocumentInfo,
  type FileChange,
  type FileUse,
  type FileUses,
  type FoundFile,
  type FoundText,
  type MergeChoice,
  type MergeEnds,
  type MergePlan,
  type ImageResult,
  type PdfArea,
  type SaveResult,
  type SourceLine,
  type SyncTex,
  type TextSearch,
  type ValueChange,
  type VersionChange,
} from '@reda/core';
import type {
  CompileReport,
  FileAction,
  PassagePlace,
  Project,
  ProjectChange,
  ShownVersions,
} from '../shared/api.ts';
import { moveDocumentSettings, readSettings } from './settings.ts';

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
  readonly #history: History;
  /** Changes by an AI assistant that the user has not decided about. */
  readonly review: ReviewStore;
  readonly #versionTimer = new VersionTimer(() => this.#recordVersion());
  /** Why the last automatic version could not be saved. The history page shows it. */
  #historyProblem: string | null = null;
  #stopWatching: (() => void) | undefined;
  /** Aborted when the project closes. */
  readonly #stop = new AbortController();
  /** Stops the compile that is running now. */
  #stopCompile: AbortController | undefined;

  /** Asks for a new second copy, in the background. */
  readonly #requestCopy: () => void;

  private constructor(root: string, compiler: CompilerAdapter, onVersion: (root: string) => void) {
    this.#root = root;
    this.#compiler = compiler;
    this.#requestCopy = () => onVersion(root);
    this.#history = new History(root, this.#requestCopy);
    this.review = new ReviewStore(root);
  }

  /**
   * Opens a folder. Throws if it does not exist.
   *
   * @param onVersion Called with the full path of the project after a version was saved, and
   *   whenever Reda has looked for changes. It must return at once.
   */
  static open(
    folder: string,
    compiler: CompilerAdapter,
    onVersion: (root: string) => void,
  ): ProjectSession {
    // realpath, so that comparing paths works even if the folder was opened by a link.
    return new ProjectSession(fs.realpathSync.native(folder), compiler, onVersion);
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
    const result = await this.#tracked.save(this.#openedPath(file), text, overwrite);
    if (result.saved) this.#versionTimer.onChange();
    return result;
  }

  /** Returns the new text if another program changed an opened file. */
  async changedText(file: string): Promise<string | null> {
    return this.#tracked.changedText(this.#openedPath(file));
  }

  /** Records that the editor now shows the other program's version. */
  async acceptChange(file: string, text: string): Promise<void> {
    this.#tracked.accept(this.#openedPath(file), text);
  }

  /** Makes a data file ready for a document; see addDataFile in core. */
  async addData(file: string, name: string, source: string, data: Uint8Array): Promise<string> {
    return addDataFile(this.#root, file, name, source, data);
  }

  /** Makes a file with program code ready for a document; see addCodeFile in core. */
  async addCode(file: string, name: string, source: string, data: Uint8Array): Promise<AddedCode> {
    return addCodeFile(this.#root, file, name, source, data);
  }

  /** Reads lines of a file with program code; see readCodeFile in core. */
  async readCode(
    file: string,
    code: string,
    first: number,
    last: number | null,
  ): Promise<CodeResult> {
    return readCodeFile(this.#root, file, code, first, last);
  }

  /**
   * Shows a file with program code in the file manager. Reda does not open it: Windows would run
   * a .bat or .py file instead of showing it.
   */
  async showCode(file: string, code: string): Promise<void> {
    shell.showItemInFolder(await resolveCodeFile(this.#root, file, code));
  }

  /** Reads a data file that a document names; see readDataFile in core. */
  async readData(file: string, data: string): Promise<string | null> {
    return readDataFile(this.#root, file, data);
  }

  /** Saves an image for the document that a file belongs to; see saveImage in core. */
  async saveImage(file: string, name: string, data: Uint8Array): Promise<string> {
    return saveImage(this.#root, file, name, data);
  }

  /** Reads an image that a file shows; see readImage in core. */
  async readImage(file: string, image: string): Promise<ImageResult> {
    return readImage(this.#root, file, image);
  }

  /** Reads what the interface shows about a complete document; see describeDocument in core. */
  async describeDocument(file: string): Promise<DocumentInfo> {
    return describeDocument(this.#root, file);
  }

  /** Adds a source to the references of a document; see addCitation in core. */
  async addCitation(file: string, doi: string): Promise<AddedCitation> {
    // Electron's own fetch uses the proxy settings of the computer, unlike that of Node.js.
    return addCitation(this.#root, file, doi, (url, options) => net.fetch(url, options));
  }

  /** Changes a value of a report; see changeValue in core. */
  async changeValue(file: string, change: ValueChange): Promise<{ mustInclude: boolean }> {
    return changeValue(this.#root, file, change);
  }

  /** Says where a new chapter can go; see planChapter in core. */
  async planChapter(file: string): Promise<ChapterPlan> {
    return planChapter(this.#root, file);
  }

  /** Creates a chapter in a file of its own; see addChapter in core. */
  async addChapter(file: string, title: string, place: ChapterPlace): Promise<FileAction> {
    const added = await addChapter(this.#root, file, title, place);
    return {
      file: added.file,
      change: await this.#describeChange([added.file, added.main]),
    };
  }

  /** Lists the lines that name a file; see findFileUses in core. */
  async fileUses(file: string): Promise<FileUses> {
    return findFileUses(this.#root, file);
  }

  /** Renames a file, with the lines that name it and everything that Reda knows about it. */
  async renameFile(file: string, name: string, seen: FileUse[]): Promise<FileAction> {
    const renamed = await renameFile(this.#root, file, name, {
      seen,
      beforeChange: () => this.#recordBefore(`Before renaming ${file}`),
    });
    if (renamed.file === file) return this.#describeAction(renamed);
    const [from, to] = [this.fullPath(file), this.fullPath(renamed.file)];
    // The file has its new name already, so a problem here must not look like a failure.
    const follow = async () => {
      await this.review.rename(file, renamed.file);
      await moveDocumentSettings(from, to);
      await this.#moveBuildFiles(from, to);
    };
    await follow().catch((error: unknown) => console.error('After renaming a file', error));
    this.#recordAfter(`Renamed ${file} to ${renamed.file}`, { from: file, to: renamed.file });
    return this.#describeAction(renamed);
  }

  /** Copies a file next to itself; see duplicateFile in core. */
  async duplicateFile(file: string): Promise<FileAction> {
    const copy = await duplicateFile(this.#root, file);
    return this.#describeAction({ file: copy, changed: [copy] });
  }

  /** Shows a file in the file manager. */
  async showFile(file: string): Promise<void> {
    shell.showItemInFolder(await resolveOwnFile(this.#root, file));
  }

  /** Moves a file to the recycle bin; see deleteFile in core. */
  async deleteFile(file: string, seen: FileUse[], removesLines: boolean): Promise<FileAction> {
    const deleted = await deleteFile(this.#root, file, {
      seen,
      removesLines,
      beforeChange: () => this.#recordBefore(`Before deleting ${file}`),
      trash: (target) => shell.trashItem(target),
    });
    await this.review
      .keep([file])
      .catch((error: unknown) => console.error('After deleting a file', error));
    this.#recordAfter(`Deleted ${file}`);
    return this.#describeAction(deleted);
  }

  /** Finds a text in all files; see searchFiles in core. */
  async searchFiles(
    search: TextSearch,
    open: { file: string; text: string } | null,
  ): Promise<FoundText> {
    return searchFiles(this.#root, search, open);
  }

  /** Replaces a text in all files; see replaceInFiles in core. */
  async replaceInFiles(
    search: TextSearch,
    replacement: string,
    seen: Pick<FoundFile, 'file' | 'count'>[],
  ): Promise<ProjectChange> {
    const short = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}...` : text);
    const names = `“${short(search.text)}” with “${short(replacement)}”`;
    const changed = await replaceInFiles(this.#root, search, replacement, seen, () =>
      this.#recordBefore(`Before replacing ${names}`),
    );
    this.#recordAfter(`Replaced ${names}`);
    return this.#describeChange(changed);
  }

  async #describeAction({ file, changed }: ChangedFiles): Promise<FileAction> {
    return { file, change: await this.#describeChange(changed) };
  }

  /** Saves a version before an action. Without this way back, the action does not happen. */
  async #recordBefore(name: string): Promise<void> {
    await this.#history.record('before-change', name);
  }

  /** Saves a version after an action, without making the user wait for it. */
  #recordAfter(name: string, renamed?: { from: string; to: string }): void {
    this.#history
      .record('changed', name, renamed)
      .catch((error: unknown) => console.error('Saving a version', error));
    // When the project closes at once, this waits until the version is saved.
    this.#versionTimer.onChange();
  }

  /** Keeps the PDF and the numbers of the last compile, for when the next one fails. */
  async #moveBuildFiles(from: string, to: string): Promise<void> {
    const placeOf = (document: string, ending: string) =>
      path.join(path.dirname(document), BUILD_FOLDER, path.parse(document).name + ending);
    for (const ending of ['.pdf', '.aux']) {
      await fs.promises.rename(placeOf(from, ending), placeOf(to, ending)).catch(() => {});
    }
  }

  /** Takes back the changes by an AI assistant in some files. */
  async undoReview(files: string[]): Promise<void> {
    for (const { file, isNew } of await this.review.list()) {
      if (!files.includes(file)) continue;
      if (isNew) {
        await shell.trashItem(await resolveInside(this.#root, file));
        await this.review.keep([file]);
      } else await this.review.undo(file);
    }
  }

  /** Reports changes in the folder until the project is closed. */
  watch(onChange: (change: ProjectChange) => void): void {
    this.#stopWatching = watchProject(this.#root, (changed) => {
      // Also counts the edits of other programs, such as an AI assistant.
      this.#versionTimer.onChange();
      this.#describeChange(changed.map((file) => relativeToProject(this.#root, file))).then(
        onChange,
        (error: unknown) => console.error('Listing the project files', error),
      );
    });
    // The state at the start, with everything that changed while the project was closed.
    void this.#recordVersion();
  }

  /** Lists saved versions; see History.list. */
  async listVersions(limit?: number): Promise<ShownVersions> {
    const list = await this.#history.list(limit);
    return { ...list, problem: this.#historyProblem };
  }

  /** Saves a version with a name. */
  async saveVersion(name: string): Promise<void> {
    await this.#history.saveNamed(name);
  }

  /** Compares a version with the files as they are now. */
  async compareVersion(id: string): Promise<FileChange[]> {
    return this.#history.compare(id);
  }

  /** Brings back a version or one file of it; see History.restore. */
  async restoreVersion(id: string, file?: string): Promise<ProjectChange> {
    const history = this.#history;
    return this.#describeChange(
      await (file === undefined ? history.restore(id) : history.restoreFile(id, file)),
    );
  }

  /** Brings back one passage; see History.restorePassage. */
  async restorePassage(file: string, passage: PassagePlace): Promise<ProjectChange> {
    return this.#describeChange(await this.#history.restorePassage(file, passage));
  }

  /** Goes on to another branch; see History.switchBranch. */
  async switchBranch(branch: string): Promise<ProjectChange> {
    return this.#describeChange(await this.#history.switchBranch(branch));
  }

  /** Starts a branch; see History.startBranch. */
  async startBranch(name: string, id?: string): Promise<ProjectChange> {
    return this.#describeChange(await this.#history.startBranch(name, id));
  }

  /** Looks what a merge would change; see History.prepareMerge. */
  async prepareMerge(branch: string): Promise<MergePlan> {
    return this.#history.prepareMerge(branch);
  }

  /** Merges a branch into the current one; see History.merge. */
  async mergeBranch(ends: MergeEnds, choices: MergeChoice[]): Promise<ProjectChange> {
    return this.#describeChange(await this.#history.merge(ends, choices));
  }

  /** Gives a branch another name. */
  async renameBranch(branch: string, name: string): Promise<void> {
    await this.#history.renameBranch(branch, name);
  }

  /** Compiles the main document that a file belongs to. */
  async compile(
    file: string,
    onProgress: (progress: CompileProgress) => void,
  ): Promise<CompileReport> {
    const result = await this.#withLimit((options) =>
      compileProjectFile(this.#compiler, this.#root, file, { ...options, onProgress }),
    );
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
      isStopped: result.stopped !== undefined,
    };
  }

  /** Stops the compile that is running, if there is one. */
  stopCompile(): void {
    this.#stopCompile?.abort();
  }

  /** Runs a compile with the time limit of the settings, so that stopCompile can stop it. */
  async #withLimit<T>(
    compile: (options: { signal: AbortSignal; timeLimitMs: number }) => Promise<T>,
  ): Promise<T> {
    // Before the first wait: the interface can ask to stop at once.
    const stop = new AbortController();
    this.#stopCompile = stop;
    try {
      const { compileLimitMs } = await readSettings();
      return await compile({
        signal: AbortSignal.any([this.#stop.signal, stop.signal]),
        timeLimitMs: compileLimitMs,
      });
    } finally {
      if (this.#stopCompile === stop) this.#stopCompile = undefined;
    }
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

  /**
   * Makes a PDF of every version of a document; see compileVersions in core. Returns null when
   * the project is closed meanwhile: then nobody waits for them.
   */
  async pdfsOf(
    rootFile: string,
    onProgress: (progress: CompileProgress) => void,
  ): Promise<{ name: string; data: Uint8Array }[] | null> {
    try {
      return await this.#withLimit((options) =>
        compileVersions(this.#compiler, this.#root, rootFile, { ...options, onProgress }),
      );
    } catch (error) {
      if (this.#stop.signal.aborted) return null;
      throw error;
    }
  }

  /** Makes a PDF with the notes in its margin; null if the project closes meanwhile. */
  async pdfWithNotes(
    rootFile: string,
    onProgress: (progress: CompileProgress) => void,
  ): Promise<NotesPdf | null> {
    try {
      return await this.#withLimit((options) =>
        compileWithNotes(this.#compiler, this.#root, rootFile, { ...options, onProgress }),
      );
    } catch (error) {
      if (this.#stop.signal.aborted) return null;
      throw error;
    }
  }

  /** Changes the versions of a document that is not in the editor. */
  async changeVersion(rootFile: string, change: VersionChange): Promise<void> {
    await changeDocumentVersion(this.#root, rootFile, change);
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

  /**
   * Stops a running compile, because the project or the app is being closed, and saves a
   * version if something has changed since the last one.
   */
  async close(): Promise<void> {
    this.#stopWatching?.();
    this.#stop.abort();
    await this.#versionTimer.finish();
    // Files that the history does not track can have changed without a new version.
    this.#requestCopy();
  }

  /** Saves an automatic version. Writing must go on when this fails, so it never throws. */
  async #recordVersion(): Promise<void> {
    try {
      await this.#history.record('automatic', 'Automatic');
      this.#historyProblem = null;
    } catch (error) {
      console.error('Saving a version', error);
      this.#historyProblem = error instanceof Error ? error.message : String(error);
    }
    // Also without a new version: a folder too large for the history can have a second copy.
    this.#requestCopy();
  }

  /** Adds the list of files that exist now to a list of changed files. */
  async #describeChange(changed: string[]): Promise<ProjectChange> {
    return { files: await listProjectFiles(this.#root), changed };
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
