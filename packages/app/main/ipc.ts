/**
 * Answers the requests that the interface sends through the preload bridge.
 *
 * Each handler matches one function of RedaApi in shared/api.ts. Arguments are checked
 * here, because the interface shows content from documents and is not fully trusted.
 */

import fs from 'node:fs';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import {
  cleanAuthor,
  findDoi,
  MERGE_CHOICES,
  type MergeChoice,
  type MergeEnds,
  isChange,
  isPaper,
  ProjectFileError,
  readCompileLimit,
  relativeToProject,
  type CompileProgress,
  type CompilerAdapter,
  type FileUse,
  type TextSearch,
  type ValueChange,
} from '@reda/core';
import {
  IpcChannel,
  type IpcAnswer,
  type PassagePlace,
  type Project,
  type RestoredProject,
} from '../shared/api.ts';
import { aiAppConfig, shareFolder, showClaudeBundle } from './aiSetup.ts';
import {
  addOwnTemplate,
  chooseLocation,
  makeDocument,
  newDocumentOptions,
  removeOwnTemplate,
} from './newDocuments.ts';
import { saveNotesPdf, saveVersions, savedPdf, savePdf, showSavedPdf } from './pdfExport.ts';
import { ProjectSession } from './projectSession.ts';
import { findRecent, folderOf, listRecent, rememberFolder } from './recentFolders.ts';
import { prepareSample } from './sample.ts';
import {
  bringBack,
  chooseCopyFolder,
  findCopies,
  findCopiesElsewhere,
  secondCopies,
} from './secondCopy.ts';
import { isTheme, readChoices, readSettings, updateSettings } from './settings.ts';
import { checkForUpdates, restartToUpdate, updateState } from './updates.ts';
import { openWebLink } from './webLinks.ts';

let session: ProjectSession | null = null;
/** Full path of the document that the user double-clicked, until the interface opens it. */
let requestedFile: string | null = null;
/** How long the second copy may take when the app quits. The window is hidden by then. */
const LAST_COPY_MS = 7000;

/** Remembers a document to open, and tells the window if there is one. */
export function requestDocument(file: string, window?: BrowserWindow): void {
  requestedFile = file;
  window?.webContents.send(IpcChannel.openRequest);
}

/** What the handlers need from the starting point of the app. */
export interface IpcOptions {
  /** The LaTeX compiler to use. */
  compiler: CompilerAdapter;
  /** Full path of the Tectonic program, passed on to the MCP server. */
  tectonicPath: string;
  /** Address of Reda's own page; requests from elsewhere are refused. */
  trustedOrigin: string;
}

/** Returns the open project, or throws if there is none. */
function currentSession(): ProjectSession {
  if (!session) throw new ProjectFileError('No folder is open.');
  return session;
}

/** Checks that an argument from the interface is text. */
function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Expected text');
  return value;
}

/** Checks that an argument from the interface is text or left out. */
function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : text(value);
}

/** Checks that an argument from the interface is a number of things to list, or left out. */
function optionalCount(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new TypeError('Expected a count');
  }
  return value;
}

/** Checks that an argument from the interface is a list of texts. */
function texts(value: unknown): string[] {
  if (!Array.isArray(value)) throw new TypeError('Expected a list');
  return value.map(text);
}

/** Checks that an argument from the interface is a number. */
function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new TypeError('Expected a number');
  return value;
}

/** Checks that an argument from the interface is the contents of a file. */
function bytes(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array)) throw new TypeError('Expected bytes');
  return value;
}

/** The window that a request comes from, which its dialogs belong to. */
function windowOf(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window) throw new Error('The window is closed.');
  return window;
}

/** Returns a function that shows the progress of a compile in the window. */
function reportTo(page: WebContents): (progress: CompileProgress) => void {
  return (progress) => {
    if (!page.isDestroyed()) page.send(IpcChannel.compileProgress, progress);
  };
}

/** Checks that an argument from the interface describes a passage. */
function passagePlace(value: unknown): PassagePlace {
  const { from, to, oldText, newText } = Object(value) as Record<string, unknown>;
  return { from: number(from), to: number(to), oldText: text(oldText), newText: text(newText) };
}

/** Checks that an argument from the interface names the two versions of a merge. */
function mergeEnds(value: unknown): MergeEnds {
  const end = (part: unknown) => {
    const { id, newest } = Object(part) as Record<string, unknown>;
    return { id: text(id), newest: text(newest) };
  };
  const { from, into } = Object(value) as Record<string, unknown>;
  return { from: end(from), into: end(into) };
}

/** Checks that an argument from the interface is a list of answers for a merge. */
function mergeChoices(value: unknown): MergeChoice[] {
  return texts(value).map((name) => {
    const choice = MERGE_CHOICES.find((other) => other === name);
    if (!choice) throw new TypeError('Expected what to keep');
    return choice;
  });
}

/** Checks that an argument from the interface describes a change of a value. */
function valueChange(value: unknown): ValueChange {
  const change = Object(value) as Record<string, unknown>;
  const command = (name: unknown) => {
    if (!/^[a-zA-Z]+$/.test(text(name))) throw new TypeError('Expected the name of a command');
    return text(name);
  };
  if (change['kind'] === 'remove') return { kind: 'remove', command: command(change['command']) };
  const entry = Object(change['value']) as Record<string, unknown>;
  return {
    kind: 'set',
    value: {
      name: text(entry['name']),
      command: command(entry['command']),
      number: text(entry['number']),
      unit: text(entry['unit']),
    },
  };
}

/** Checks that an argument from the interface is a list of objects, and reads each of them. */
function listOf<T>(value: unknown, read: (entry: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value)) throw new TypeError('Expected a list');
  return value.map((entry) => read(Object(entry) as Record<string, unknown>));
}

/** Checks that an argument from the interface lists lines that name a file. */
function fileUses(value: unknown): FileUse[] {
  return listOf(value, (use) => ({
    file: text(use['file']),
    line: number(use['line']),
    text: text(use['text']),
    canChange: use['canChange'] === true,
  }));
}

/** Checks that an argument from the interface says what to look for. */
function textSearch(value: unknown): TextSearch {
  const search = Object(value) as Record<string, unknown>;
  return {
    text: text(search['text']),
    matchCase: search['matchCase'] === true,
    wholeWord: search['wholeWord'] === true,
  };
}

/**
 * Replaces the open project and remembers it for the next start.
 *
 * @param file Full path of the document to show first.
 */
async function openFolder(
  folder: string,
  { compiler, tectonicPath }: IpcOptions,
  page: WebContents,
  file?: string,
): Promise<Project> {
  const next = ProjectSession.open(folder, compiler, (root) => secondCopies().request(root));
  const project = await next.describe();
  if (file) {
    const wanted = relativeToProject(next.folder, fs.realpathSync.native(file));
    if (project.files.includes(wanted)) project.startFile = wanted;
  }
  // The last version of the old project is saved while the new one opens.
  void session?.close();
  session = next;
  secondCopies().setOpen(next.folder);
  next.watch((change) => {
    if (!page.isDestroyed()) page.send(IpcChannel.projectChange, change);
  });
  await rememberFolder(next.folder);
  // Editing must also work when this fails; then only AI apps do not see the new folder.
  await shareFolder(next.folder, tectonicPath).catch((error: unknown) => {
    console.error('Sharing the folder with AI apps', error);
  });
  return project;
}

/** Registers every request handler. Call once, before the window opens. */
export function registerIpcHandlers(options: IpcOptions): void {
  /** Registers one handler and turns its result or error into an IpcAnswer. */
  function handle<T>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T>,
  ): void {
    ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<IpcAnswer<T>> => {
      if (!event.senderFrame?.url.startsWith(`${options.trustedOrigin}/`)) {
        return { ok: false, message: 'Request refused.' };
      }
      try {
        return { ok: true, value: await handler(event, ...args) };
      } catch (error) {
        // Expected problems already have a readable message; others go to the terminal.
        if (!(error instanceof ProjectFileError)) console.error(channel, error);
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    });
  }

  handle(IpcChannel.chooseFolder, async (event) => {
    const choice = await dialog.showOpenDialog(windowOf(event), {
      title: 'Open a folder with LaTeX documents',
      properties: ['openDirectory', 'createDirectory'],
    });
    return choice.filePaths[0] ? openFolder(choice.filePaths[0], options, event.sender) : null;
  });

  handle(IpcChannel.recentFolders, listRecent);

  handle(IpcChannel.openRecent, async (event, id) =>
    openFolder(await findRecent(text(id)), options, event.sender),
  );

  handle(IpcChannel.openSample, async (event) =>
    openFolder(await prepareSample(), options, event.sender),
  );

  handle(IpcChannel.newDocumentOptions, newDocumentOptions);

  handle(IpcChannel.chooseLocation, async (event) => chooseLocation(windowOf(event)));

  handle(IpcChannel.createDocument, async (event, document) => {
    const { template, title, author, paper } = Object(document) as Record<string, unknown>;
    const folder = await makeDocument({
      template: text(template),
      title: text(title),
      author: text(author),
      paper: isPaper(paper) ? paper : null,
    });
    return openFolder(folder, options, event.sender);
  });

  handle(IpcChannel.addTemplate, async (event) => addOwnTemplate(windowOf(event)));

  handle(IpcChannel.removeTemplate, async (_event, id) => removeOwnTemplate(text(id)));

  /** Opens the document that the user double-clicked; null if there is none. */
  const openRequested = async (page: WebContents): Promise<Project | null> => {
    const file = requestedFile;
    requestedFile = null;
    return file ? openFolder(await folderOf(file), options, page, file) : null;
  };

  handle(IpcChannel.openRequested, async (event) => openRequested(event.sender));

  handle(IpcChannel.reopenLastFolder, async (event) => {
    const requested = await openRequested(event.sender);
    if (requested) return requested;
    const { lastFolder } = await readSettings();
    if (!lastFolder) return null;
    // The folder may have been moved or deleted since; then start without one.
    return openFolder(lastFolder, options, event.sender).catch(() => null);
  });

  handle(IpcChannel.readFile, async (_event, file) => currentSession().readFile(text(file)));

  handle(IpcChannel.saveFile, async (_event, file, content, overwrite) =>
    currentSession().saveFile(text(file), text(content), overwrite === true),
  );

  handle(IpcChannel.changedText, async (_event, file) => currentSession().changedText(text(file)));

  handle(IpcChannel.acceptChange, async (_event, file, content) =>
    currentSession().acceptChange(text(file), text(content)),
  );

  handle(IpcChannel.planChapter, async (_event, file) => currentSession().planChapter(text(file)));

  handle(IpcChannel.addChapter, async (_event, file, title, place) => {
    const { at, label } = Object(place) as Record<string, unknown>;
    return currentSession().addChapter(text(file), text(title), {
      at: number(at),
      label: text(label),
    });
  });

  handle(IpcChannel.fileUses, async (_event, file) => currentSession().fileUses(text(file)));

  handle(IpcChannel.renameFile, async (_event, file, name, seen) =>
    currentSession().renameFile(text(file), text(name), fileUses(seen)),
  );

  handle(IpcChannel.duplicateFile, async (_event, file) =>
    currentSession().duplicateFile(text(file)),
  );

  handle(IpcChannel.showFile, async (_event, file) => currentSession().showFile(text(file)));

  handle(IpcChannel.deleteFile, async (_event, file, seen, removesLines) =>
    currentSession().deleteFile(text(file), fileUses(seen), removesLines === true),
  );

  handle(IpcChannel.searchFiles, async (_event, search, open) => {
    const { file, text: content } = Object(open) as Record<string, unknown>;
    return currentSession().searchFiles(
      textSearch(search),
      open === null ? null : { file: text(file), text: text(content) },
    );
  });

  handle(IpcChannel.replaceInFiles, async (_event, search, replacement, seen) =>
    currentSession().replaceInFiles(
      textSearch(search),
      text(replacement),
      listOf(seen, ({ file, count }) => ({ file: text(file), count: number(count) })),
    ),
  );

  handle(IpcChannel.addData, async (_event, file, name, source, data) =>
    currentSession().addData(text(file), text(name), text(source), bytes(data)),
  );

  handle(IpcChannel.addCode, async (_event, file, name, source, data) =>
    currentSession().addCode(text(file), text(name), text(source), bytes(data)),
  );

  handle(IpcChannel.readCode, async (_event, file, path, first, last) =>
    currentSession().readCode(
      text(file),
      text(path),
      number(first),
      last === null ? null : number(last),
    ),
  );

  handle(IpcChannel.showCode, async (_event, file, path) =>
    currentSession().showCode(text(file), text(path)),
  );

  handle(IpcChannel.readData, async (_event, file, data) =>
    currentSession().readData(text(file), text(data)),
  );

  handle(IpcChannel.saveImage, async (_event, file, name, data) =>
    currentSession().saveImage(text(file), text(name), bytes(data)),
  );

  handle(IpcChannel.readImage, async (_event, file, image) =>
    currentSession().readImage(text(file), text(image)),
  );

  handle(IpcChannel.describeDocument, async (_event, file) =>
    currentSession().describeDocument(text(file)),
  );

  handle(IpcChannel.addCitation, async (_event, file, doi) => {
    const checked = findDoi(text(doi));
    if (!checked) throw new ProjectFileError('This is not a DOI.');
    return currentSession().addCitation(text(file), checked);
  });

  handle(IpcChannel.listVersions, async (_event, limit) =>
    currentSession().listVersions(optionalCount(limit)),
  );

  handle(IpcChannel.saveVersion, async (_event, name) => currentSession().saveVersion(text(name)));

  handle(IpcChannel.compareVersion, async (_event, id) =>
    currentSession().compareVersion(text(id)),
  );

  handle(IpcChannel.restoreVersion, async (_event, id, file) =>
    currentSession().restoreVersion(text(id), optionalText(file)),
  );

  handle(IpcChannel.restorePassage, async (_event, file, passage) =>
    currentSession().restorePassage(text(file), passagePlace(passage)),
  );

  handle(IpcChannel.switchBranch, async (_event, branch) =>
    currentSession().switchBranch(text(branch)),
  );

  handle(IpcChannel.startBranch, async (_event, name, id) =>
    currentSession().startBranch(text(name), optionalText(id)),
  );

  handle(IpcChannel.renameBranch, async (_event, branch, name) =>
    currentSession().renameBranch(text(branch), text(name)),
  );

  handle(IpcChannel.prepareMerge, async (_event, branch) =>
    currentSession().prepareMerge(text(branch)),
  );

  handle(IpcChannel.mergeBranch, async (_event, ends, choices) =>
    currentSession().mergeBranch(mergeEnds(ends), mergeChoices(choices)),
  );

  handle(IpcChannel.compile, async (event, file) =>
    currentSession().compile(text(file), reportTo(event.sender)),
  );

  handle(IpcChannel.stopCompile, async () => session?.stopCompile());

  handle(IpcChannel.savePdf, async (event, rootFile, chooseAgain) =>
    savePdf(windowOf(event), await currentSession().pdfOf(text(rootFile)), chooseAgain === true),
  );

  handle(IpcChannel.saveAllVersions, async (event, rootFile) => {
    const session = currentSession();
    const file = text(rootFile);
    return saveVersions(windowOf(event), session.fullPath(file), () =>
      session.pdfsOf(file, reportTo(event.sender)),
    );
  });

  handle(IpcChannel.saveNotesPdf, async (event, rootFile) => {
    const session = currentSession();
    const file = text(rootFile);
    return saveNotesPdf(windowOf(event), session.fullPath(file), () =>
      session.pdfWithNotes(file, reportTo(event.sender)),
    );
  });

  handle(IpcChannel.changeVersion, async (_event, rootFile, change) => {
    const { kind, name } = Object(change) as Record<string, unknown>;
    if (kind !== 'add' && kind !== 'remove' && kind !== 'show') {
      throw new TypeError('Expected a change of a version');
    }
    await currentSession().changeVersion(text(rootFile), { kind, name: text(name) });
  });

  handle(IpcChannel.savedPdf, async (_event, rootFile) =>
    savedPdf(currentSession().fullPath(text(rootFile))),
  );

  handle(IpcChannel.showSavedPdf, async (_event, rootFile) =>
    showSavedPdf(currentSession().fullPath(text(rootFile))),
  );

  handle(IpcChannel.sourceAt, async (_event, rootFile, page, x, y) =>
    currentSession().sourceAt(text(rootFile), number(page), number(x), number(y)),
  );

  handle(IpcChannel.pdfAreaOf, async (_event, rootFile, file, line) =>
    currentSession().pdfAreaOf(text(rootFile), text(file), number(line)),
  );

  handle(IpcChannel.openWebLink, async (_event, address) => openWebLink(text(address)));

  handle(IpcChannel.changeValue, async (_event, file, change) =>
    currentSession().changeValue(text(file), valueChange(change)),
  );

  handle(IpcChannel.readReview, async () => {
    const { review } = currentSession();
    if ((await readSettings()).reviewAiEdits) return review.list();
    // Otherwise they would all appear when the user turns this on again.
    if ((await review.list()).length > 0) await review.keep();
    return [];
  });

  handle(IpcChannel.decideReview, async (_event, file, known, changes) => {
    if (!Array.isArray(changes) || !changes.every(isChange)) {
      throw new TypeError('Expected changes');
    }
    return currentSession().review.decide(text(file), texts(known), changes);
  });

  handle(IpcChannel.keepReview, async (_event, files) =>
    currentSession().review.keep(files === undefined ? undefined : texts(files)),
  );

  handle(IpcChannel.undoReview, async (_event, files) => currentSession().undoReview(texts(files)));

  handle(IpcChannel.documentChoices, async (_event, rootFile) => {
    const document = currentSession().fullPath(text(rootFile));
    return (await readSettings()).documents[document] ?? readChoices(null);
  });

  handle(IpcChannel.saveDocumentChoices, async (_event, rootFile, value) => {
    const document = currentSession().fullPath(text(rootFile));
    const choices = readChoices(value);
    await updateSettings(({ documents }) => {
      // Added again at the end, because the oldest ones are forgotten first.
      const others = Object.entries(documents).filter(([name]) => name !== document);
      return { documents: { ...Object.fromEntries(others), [document]: choices } };
    });
  });

  handle(IpcChannel.getSecondCopy, async () => secondCopies().state());

  handle(IpcChannel.chooseCopyFolder, async (event) => chooseCopyFolder(windowOf(event)));

  handle(IpcChannel.setSecondCopy, async (_event, isOn) => secondCopies().setOn(isOn === true));

  handle(IpcChannel.copyNow, async () => secondCopies().request(currentSession().folder));

  handle(IpcChannel.findCopies, async () => findCopies());

  handle(IpcChannel.findCopiesElsewhere, async (event) => findCopiesElsewhere(windowOf(event)));

  handle(IpcChannel.openCopy, async (event, id): Promise<RestoredProject | null> => {
    const restored = await bringBack(windowOf(event), text(id));
    if (!restored) return null;
    const project = await openFolder(restored.folder, options, event.sender);
    return { project, notice: restored.notice };
  });

  handle(IpcChannel.getSettings, async () => {
    const { compileDelayMs, compileLimitMs, theme, automaticUpdates, reviewAiEdits, noteName } =
      await readSettings();
    return { compileDelayMs, compileLimitMs, theme, automaticUpdates, reviewAiEdits, noteName };
  });

  handle(IpcChannel.saveSettings, async (_event, settings) => {
    const { compileDelayMs, compileLimitMs, theme, automaticUpdates, reviewAiEdits, noteName } =
      Object(settings) as Record<string, unknown>;
    const delay = compileDelayMs === undefined ? null : number(compileDelayMs);
    const limit = compileLimitMs === undefined ? null : readCompileLimit(number(compileLimitMs));
    if (theme !== undefined && !isTheme(theme)) throw new TypeError('Expected a theme');
    // The page follows this without knowing about it, and so do the system's own dialogs.
    if (theme) nativeTheme.themeSource = theme;
    await updateSettings(() => ({
      ...(delay !== null && { compileDelayMs: delay }),
      ...(limit !== null && { compileLimitMs: limit }),
      ...(theme && { theme }),
      ...(typeof automaticUpdates === 'boolean' && { automaticUpdates }),
      ...(typeof reviewAiEdits === 'boolean' && { reviewAiEdits }),
      ...(typeof noteName === 'string' && { noteName: cleanAuthor(noteName) }),
    }));
    // An assistant's compiles have the same limit.
    if (limit !== null && session) await shareFolder(session.folder, options.tectonicPath);
  });

  handle(IpcChannel.getVersion, async () => app.getVersion());

  handle(IpcChannel.getUpdateState, async () => updateState());

  handle(IpcChannel.checkForUpdates, checkForUpdates);

  handle(IpcChannel.restartToUpdate, async () => restartToUpdate());

  handle(IpcChannel.getAiAppConfig, async () => aiAppConfig());

  handle(IpcChannel.showClaudeBundle, async () => showClaudeBundle());
}

/**
 * Stops a running compile, saves the last version and updates the second copy, because the app is
 * about to quit.
 */
export async function closeProject(): Promise<void> {
  await session?.close();
  await secondCopies().finish(LAST_COPY_MS);
}
