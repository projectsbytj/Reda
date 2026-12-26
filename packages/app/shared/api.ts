/**
 * The contract between the interface (renderer) and the system side (main process).
 *
 * Both sides and the preload bridge import these types, so TypeScript reports an error if
 * one of them changes without the others. This file holds no logic.
 *
 * File paths are always relative to the open project folder and use "/". The interface
 * never sees or sends full paths, so it cannot ask for files outside the project.
 */

import type {
  AddedCitation,
  AddedCode,
  CodeResult,
  ChapterPlace,
  ChapterPlan,
  CompileProgress,
  Diagnostic,
  DocumentInfo,
  FileChange,
  FileUse,
  FileUses,
  FoundCopies,
  FoundFile,
  FoundText,
  MergeChoice,
  MergeEnds,
  MergePlan,
  ImageResult,
  Paper,
  Passage,
  PdfArea,
  SaveResult,
  SecondCopyState,
  SourceLine,
  TextSearch,
  VersionList,
  ReviewedFile,
  VersionChange,
  AiChange,
  ValueChange,
} from '@reda/core/browser';

/** The open project folder. */
export interface Project {
  /** Name of the folder. */
  name: string;
  /** The LaTeX files in it. */
  files: string[];
  /** The file to show first, or null if there are no LaTeX files. */
  startFile: string | null;
}

/** Something in the project folder changed; by Reda itself or by another program. */
export interface ProjectChange {
  /** All LaTeX files that exist now. */
  files: string[];
  /** The files that were added, changed or deleted, including images and data. */
  changed: string[];
}

/** The result of an action with one file. */
export interface FileAction {
  /** The file, with its new name if it has one. */
  file: string;
  change: ProjectChange;
}

/** What the interface needs to know about a finished compile. */
export interface CompileReport {
  /** The main document that was compiled; it can differ from the open file. */
  rootFile: string;
  success: boolean;
  diagnostics: Diagnostic[];
  /** The newest PDF that exists. After a failed compile this is the last good one. */
  pdf: Uint8Array | null;
  durationMs: number;
  offline: boolean;
  /** True when the user or the time limit stopped it before its end. */
  isStopped: boolean;
}

/** The versions for the history page. */
export interface ShownVersions extends VersionList {
  /** Why Reda could not save a version by itself; null if there was no problem. */
  problem: string | null;
}

/** The part of a passage that is needed to restore it. */
export type PassagePlace = Pick<Passage, 'from' | 'to' | 'oldText' | 'newText'>;

/** A folder that was open before. The interface only gets text to show, and an id. */
export interface RecentFolder {
  id: string;
  /** Name of the folder. */
  name: string;
  /** The folder that contains it, to tell two folders with the same name apart. */
  location: string;
}

/** A starting point for a new document. */
export interface Template {
  id: string;
  name: string;
  /** What it is for; empty for templates of the user. */
  description: string;
  /** True for a template that the user has added, which can be removed again. */
  isOwn: boolean;
}

/** What the window for a new document shows. */
export interface NewDocumentOptions {
  templates: Template[];
  /** The folder that gets the folder of the document; only text to show. */
  location: string;
  /** The name that was typed the last time. */
  author: string;
  /** The paper of the last new document, or the one that is usual in this country. */
  paper: Paper;
}

/** What the user chose there. */
export interface NewDocument {
  template: string;
  title: string;
  author: string;
  /** Null for a template of the user, which keeps its own paper. */
  paper: Paper | null;
}

/** Light or dark colours, or whatever the computer uses. */
export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Choices that are remembered between sessions. */
export interface Settings {
  /** Time between the last keystroke and the compile. */
  compileDelayMs: number;
  /** Reda stops a compile this long after its last download. */
  compileLimitMs: number;
  theme: Theme;
  /** Look for a new version of Reda at every start. */
  automaticUpdates: boolean;
  /** Let the user decide about each change by an AI assistant. */
  reviewAiEdits: boolean;
  /** The name on new notes. */
  noteName: string;
}

/** What the user has chosen for one document, which is not part of the document itself. */
export interface DocumentChoices {
  /** Ids of findings of the check that are there on purpose. */
  ignored: string[];
}

/** A project that was brought back from a second copy. */
export interface RestoredProject {
  project: Project;
  /** What could not be brought back, or null. */
  notice: string | null;
}

/** What is known about a newer version of Reda. */
export type UpdateState =
  /** Unavailable: this copy was not installed. Idle: not looked yet. */
  | { phase: 'unavailable' | 'idle' | 'checking' | 'latest' | 'failed' }
  | { phase: 'downloading' | 'ready'; version: string };

/** Everything the interface may ask the system to do, available as window.reda. */
export interface RedaApi {
  /** Lets the user choose a folder; returns null if they cancel. */
  chooseFolder(): Promise<Project | null>;
  /** Lists the folders that were open before, the newest first. */
  recentFolders(): Promise<RecentFolder[]>;
  /** Opens one of them. */
  openRecent(id: string): Promise<Project>;
  /** Opens the sample document. The first time, a copy is placed in the user's documents. */
  openSample(): Promise<Project>;
  /** Returns what the window for a new document shows. */
  newDocumentOptions(): Promise<NewDocumentOptions>;
  /** Lets the user choose where new documents go. Returns null if they cancel. */
  chooseLocation(): Promise<string | null>;
  /** Creates a document in a folder of its own, at the chosen place, and opens it. */
  createDocument(document: NewDocument): Promise<Project>;
  /** Lets the user choose a folder to keep as a template. Returns null if they cancel. */
  addTemplate(): Promise<Template | null>;
  /** Moves a template of the user to the recycle bin. */
  removeTemplate(id: string): Promise<void>;
  /**
   * Opens the document that Reda was started with, or else the folder of the previous
   * session. Returns null if there is neither.
   */
  reopenLastFolder(): Promise<Project | null>;
  /** Opens the document that the user double-clicked while Reda was open already. */
  openRequested(): Promise<Project | null>;
  readFile(file: string): Promise<string>;
  /**
   * Saves an opened file. It is not saved if another program changed it in the meantime,
   * unless `overwrite` is true.
   */
  saveFile(file: string, text: string, overwrite: boolean): Promise<SaveResult>;
  /** Returns the new text if another program changed an opened file, otherwise null. */
  changedText(file: string): Promise<string | null>;
  /** Tells the system that the editor now shows the other program's version. */
  acceptChange(file: string, text: string): Promise<void>;
  /** Says where a new chapter can go in the document that a file belongs to. */
  planChapter(file: string): Promise<ChapterPlan>;
  /**
   * Creates a chapter in a file of its own, and includes it in the main document.
   *
   * @param place One of the places of planChapter.
   */
  addChapter(file: string, title: string, place: ChapterPlace): Promise<FileAction>;
  /** Lists the lines in all files that name a file, such as \input{beams}. */
  fileUses(file: string): Promise<FileUses>;
  /**
   * Renames a file in its folder, and changes the lines that name it.
   *
   * @param seen The lines that the user has seen. Nothing happens if there are others now.
   */
  renameFile(file: string, name: string, seen: FileUse[]): Promise<FileAction>;
  /** Copies a file next to itself. */
  duplicateFile(file: string): Promise<FileAction>;
  /** Shows a file in the file manager. */
  showFile(file: string): Promise<void>;
  /**
   * Moves a file to the recycle bin, after a version is saved.
   *
   * @param removesLines True to remove the lines in `seen` too.
   */
  deleteFile(file: string, seen: FileUse[], removesLines: boolean): Promise<FileAction>;
  /**
   * Finds a text in all files.
   *
   * @param open The file in the editor, with its text of now.
   */
  searchFiles(search: TextSearch, open: { file: string; text: string } | null): Promise<FoundText>;
  /**
   * Replaces a text in all files on the disk, after a version is saved.
   *
   * @param seen What the user has seen. Nothing happens if the files are different now.
   */
  replaceInFiles(
    search: TextSearch,
    replacement: string,
    seen: Pick<FoundFile, 'file' | 'count'>[],
  ): Promise<ProjectChange>;
  /**
   * Saves an image for the document that the file belongs to, and returns the path to write
   * in that document.
   */
  saveImage(file: string, name: string, data: Uint8Array): Promise<string>;
  /**
   * Makes a data file ready for the document that the file belongs to, and returns the path
   * to write in that document.
   */
  addData(file: string, data: File): Promise<string>;
  /**
   * Makes a file with program code ready for the document that the file belongs to. A file from
   * outside the project is copied.
   */
  addCode(file: string, code: File): Promise<AddedCode>;
  /**
   * Reads the first lines of a file with program code, to draw them in the visual view.
   *
   * @param path The path in the document; files outside the project are refused.
   * @param last The last line, or null for the end of the file.
   */
  readCode(file: string, path: string, first: number, last: number | null): Promise<CodeResult>;
  /** Shows a file with program code in the file manager. */
  showCode(file: string, path: string): Promise<void>;
  /** Reads a data file that a document names; null if the project does not have it. */
  readData(file: string, path: string): Promise<string | null>;
  /**
   * Reads an image that a file shows with \includegraphics, to draw it in the visual view.
   * The path is the one in the document; images outside the project are refused.
   */
  readImage(file: string, image: string): Promise<ImageResult>;
  /**
   * Looks up a DOI on the internet and adds the source to the list of references of the
   * document that the file belongs to.
   */
  addCitation(file: string, doi: string): Promise<AddedCitation>;
  /**
   * Lists the newest saved versions of the project, on all branches.
   *
   * @param limit How many versions, if the usual number is not enough.
   */
  listVersions(limit?: number): Promise<ShownVersions>;
  /** Saves the files as they are on disk under a name. */
  saveVersion(name: string): Promise<void>;
  /** Lists the files that are different now from what they were in a version. */
  compareVersion(id: string): Promise<FileChange[]>;
  /**
   * Brings back a version, or one file of it. The current state is saved as a version first.
   * After a whole version, new versions go on from there, on a branch of their own if needed.
   * Returns the project after that.
   */
  restoreVersion(id: string, file?: string): Promise<ProjectChange>;
  /** Goes on to the newest version of a branch. The current state is saved first. */
  switchBranch(branch: string): Promise<ProjectChange>;
  /** Starts a branch at a version, or at the current text, and goes on there. */
  startBranch(name: string, id?: string): Promise<ProjectChange>;
  /**
   * Looks what merging a branch into the current one would change, and what the user has to
   * decide. The current state is saved first.
   */
  prepareMerge(branch: string): Promise<MergePlan>;
  /** Merges a branch into the current one, with an answer for each question of the plan. */
  mergeBranch(ends: MergeEnds, choices: MergeChoice[]): Promise<ProjectChange>;
  /** Gives a branch another name. */
  renameBranch(branch: string, name: string): Promise<void>;
  /** Brings back one passage of a file. The current state is saved as a version first. */
  restorePassage(file: string, passage: PassagePlace): Promise<ProjectChange>;
  /** Reads all files of the document that a file belongs to, with the numbers of LaTeX. */
  describeDocument(file: string): Promise<DocumentInfo>;
  /** Compiles the document that the file belongs to. */
  compile(file: string): Promise<CompileReport>;
  /** Stops the compile that is running, if there is one. Its report arrives as usual. */
  stopCompile(): Promise<void>;
  /**
   * Saves the newest PDF of a main document where the user wants it, and remembers the place.
   *
   * @param chooseAgain Ask for the place, also when there is one already.
   * @returns The name of the saved file, or null if the user cancels.
   */
  savePdf(rootFile: string, chooseAgain: boolean): Promise<string | null>;
  /**
   * Makes a PDF of every version of a document and saves them in a folder that the user
   * chooses. Returns the names of the files, or null if the user cancels.
   */
  saveAllVersions(rootFile: string): Promise<string[] | null>;
  /**
   * Saves a PDF with the notes in its margin where the user chooses. Null if the user cancels.
   * `isBesideText` is false if the notes are only on the last page.
   */
  saveNotesPdf(rootFile: string): Promise<{ name: string; isBesideText: boolean } | null>;
  /** Changes the versions in a main document that is not in the editor. */
  changeVersion(rootFile: string, change: VersionChange): Promise<void>;
  /** The name of the file that "Save PDF" updates, or null if there is none yet. */
  savedPdf(rootFile: string): Promise<string | null>;
  /** Shows that file in the file manager. */
  showSavedPdf(rootFile: string): Promise<void>;
  /**
   * Finds the source line of a place in the PDF of a main document. The place is in PDF
   * points from the top left corner of the page. Returns null if nothing is there.
   */
  sourceAt(rootFile: string, page: number, x: number, y: number): Promise<SourceLine | null>;
  /** Finds where a source line is in the PDF of a main document. */
  pdfAreaOf(rootFile: string, file: string, line: number): Promise<PdfArea | null>;
  /** Opens a web or mail address of a PDF outside Reda, after the user has agreed. */
  openWebLink(address: string): Promise<void>;
  /**
   * Changes a value in the file values.tex of the document that a file belongs to.
   *
   * @returns Whether the open file must still read that file, which the editor adds.
   */
  changeValue(file: string, change: ValueChange): Promise<{ mustInclude: boolean }>;
  /** Lists the changes by an AI assistant that the user has not decided about. */
  readReview(): Promise<ReviewedFile[]>;
  /**
   * Saves which changes of a file are left.
   *
   * @param known Ids of all changes that the interface knew.
   */
  decideReview(file: string, known: string[], changes: AiChange[]): Promise<void>;
  /** Keeps all changes in some files, or in all of them. */
  keepReview(files?: string[]): Promise<void>;
  /** Takes back all changes in some files. Files by the assistant go to the recycle bin. */
  undoReview(files: string[]): Promise<void>;
  /** What the user has chosen for a main document. */
  documentChoices(rootFile: string): Promise<DocumentChoices>;
  saveDocumentChoices(rootFile: string, choices: DocumentChoices): Promise<void>;
  /** What the settings and the status bar show about the second copy of the open project. */
  getSecondCopy(): Promise<SecondCopyState>;
  /** Lets the user choose the folder for all second copies. Returns false if they cancel. */
  chooseCopyFolder(): Promise<boolean>;
  /** Turns the second copies on or off. Copies that exist stay. */
  setSecondCopy(isOn: boolean): Promise<void>;
  /** Copies the open project now, as it is on the disk. */
  copyNow(): Promise<void>;
  /** Lists the projects in the folder for second copies; null if none was chosen. */
  findCopies(): Promise<FoundCopies | null>;
  /** Lets the user choose a folder with second copies. Returns null if they cancel. */
  findCopiesElsewhere(): Promise<FoundCopies | null>;
  /**
   * Lets the user choose a place, brings a project back into a new folder there and opens it.
   * Returns null if they cancel.
   *
   * @param id The id of a copy in the last list.
   */
  openCopy(id: string): Promise<RestoredProject | null>;
  /** Calls the listener when there is news about the second copy. Returns a stop function. */
  onSecondCopy(listener: (state: SecondCopyState) => void): () => void;
  getSettings(): Promise<Settings>;
  /** Changes some settings and keeps the others. */
  saveSettings(settings: Partial<Settings>): Promise<void>;
  /** Returns the MCP settings, as JSON, that connect an AI app to Reda. */
  getAiAppConfig(): Promise<string>;
  /** Shows the extension for Claude Desktop in the file manager. */
  showClaudeBundle(): Promise<void>;
  /** The version of Reda, such as "0.1.0". */
  getVersion(): Promise<string>;
  getUpdateState(): Promise<UpdateState>;
  /** Looks for a new version. The result arrives through onUpdateState. */
  checkForUpdates(): Promise<void>;
  /** Saves, closes Reda, installs the downloaded version and opens it. */
  restartToUpdate(): Promise<void>;
  /** Calls the listener when there is news about an update. Returns a stop function. */
  onUpdateState(listener: (state: UpdateState) => void): () => void;
  /** Calls the listener when a document waits for openRequested. Returns a stop function. */
  onOpenRequest(listener: () => void): () => void;
  /** Calls the listener when a running compile changes phase. Returns a stop function. */
  onCompileProgress(listener: (progress: CompileProgress) => void): () => void;
  /** Calls the listener when files in the project change. Returns a stop function. */
  onProjectChange(listener: (change: ProjectChange) => void): () => void;
  /** Sets what must finish before the window may close, such as saving. */
  onBeforeClose(finish: () => Promise<void>): () => void;
}

/** Message names used between the processes, kept here so both sides match. */
export const IpcChannel = {
  chooseFolder: 'project:choose-folder',
  recentFolders: 'project:recent',
  openRecent: 'project:open-recent',
  openSample: 'project:open-sample',
  reopenLastFolder: 'project:reopen-last',
  newDocumentOptions: 'new:options',
  chooseLocation: 'new:choose-location',
  createDocument: 'new:create',
  addTemplate: 'new:add-template',
  removeTemplate: 'new:remove-template',
  openRequested: 'project:open-requested',
  openRequest: 'project:open-request',
  readFile: 'file:read',
  saveFile: 'file:save',
  changedText: 'file:changed-text',
  acceptChange: 'file:accept-change',
  planChapter: 'chapter:plan',
  addChapter: 'chapter:add',
  fileUses: 'file:uses',
  renameFile: 'file:rename',
  duplicateFile: 'file:duplicate',
  showFile: 'file:show',
  deleteFile: 'file:delete',
  searchFiles: 'search:find',
  replaceInFiles: 'search:replace',
  saveImage: 'image:save',
  addData: 'data:add',
  readData: 'data:read',
  addCode: 'code:add',
  readCode: 'code:read',
  showCode: 'code:show',
  readImage: 'image:read',
  addCitation: 'citation:add',
  listVersions: 'version:list',
  saveVersion: 'version:save',
  compareVersion: 'version:compare',
  restoreVersion: 'version:restore',
  restorePassage: 'version:restore-passage',
  switchBranch: 'branch:switch',
  startBranch: 'branch:start',
  renameBranch: 'branch:rename',
  prepareMerge: 'branch:prepare-merge',
  mergeBranch: 'branch:merge',
  projectChange: 'project:change',
  describeDocument: 'document:describe',
  compile: 'compile:run',
  stopCompile: 'compile:stop',
  compileProgress: 'compile:progress',
  savePdf: 'pdf:save',
  saveAllVersions: 'pdf:save-versions',
  saveNotesPdf: 'pdf:save-notes',
  changeVersion: 'document:version',
  savedPdf: 'pdf:saved',
  showSavedPdf: 'pdf:show-saved',
  sourceAt: 'pdf:source-at',
  pdfAreaOf: 'pdf:area-of',
  openWebLink: 'pdf:open-web-link',
  changeValue: 'values:change',
  readReview: 'review:read',
  decideReview: 'review:decide',
  keepReview: 'review:keep',
  undoReview: 'review:undo',
  documentChoices: 'choices:get',
  saveDocumentChoices: 'choices:save',
  getSecondCopy: 'copy:get-state',
  secondCopyState: 'copy:state',
  chooseCopyFolder: 'copy:choose-folder',
  setSecondCopy: 'copy:set',
  copyNow: 'copy:now',
  findCopies: 'copy:find',
  findCopiesElsewhere: 'copy:find-elsewhere',
  openCopy: 'copy:open',
  getSettings: 'settings:get',
  saveSettings: 'settings:save',
  getAiAppConfig: 'ai:get-app-config',
  showClaudeBundle: 'ai:show-claude-bundle',
  getVersion: 'app:version',
  getUpdateState: 'update:get-state',
  updateState: 'update:state',
  checkForUpdates: 'update:check',
  restartToUpdate: 'update:restart',
  beforeClose: 'window:before-close',
  readyToClose: 'window:ready-to-close',
} as const;

/**
 * An answer from the main process. Electron adds technical text to thrown errors, so
 * problems travel as data and the preload script turns them back into errors.
 */
export type IpcAnswer<T> = { ok: true; value: T } | { ok: false; message: string };
