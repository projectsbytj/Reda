/**
 * Answers the requests that the interface sends through the preload bridge.
 *
 * Each handler matches one function of RedaApi in shared/api.ts. Arguments are checked
 * here, because the interface shows content from documents and is not fully trusted.
 */

import {
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import { findDoi, ProjectFileError, type CompilerAdapter } from '@reda/core';
import { IpcChannel, type IpcAnswer, type Project } from '../shared/api.ts';
import { aiAppConfig, shareFolder, showClaudeBundle } from './aiSetup.ts';
import { ProjectSession } from './projectSession.ts';
import { readSettings, updateSettings } from './settings.ts';

let session: ProjectSession | null = null;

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

/** Replaces the open project and remembers it for the next start. */
async function openFolder(
  folder: string,
  { compiler, tectonicPath }: IpcOptions,
  page: WebContents,
): Promise<Project> {
  const next = ProjectSession.open(folder, compiler);
  const project = await next.describe();
  session?.close();
  session = next;
  next.watch((change) => {
    if (!page.isDestroyed()) page.send(IpcChannel.projectChange, change);
  });
  await updateSettings({ lastFolder: folder });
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
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return null;
    const choice = await dialog.showOpenDialog(window, {
      title: 'Open a folder with LaTeX documents',
      properties: ['openDirectory', 'createDirectory'],
    });
    return choice.filePaths[0] ? openFolder(choice.filePaths[0], options, event.sender) : null;
  });

  handle(IpcChannel.reopenLastFolder, async (event) => {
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

  handle(IpcChannel.saveImage, async (_event, file, name, data) =>
    currentSession().saveImage(text(file), text(name), bytes(data)),
  );

  handle(IpcChannel.addCitation, async (_event, file, doi) => {
    const checked = findDoi(text(doi));
    if (!checked) throw new ProjectFileError('This is not a DOI.');
    return currentSession().addCitation(text(file), checked);
  });

  handle(IpcChannel.compile, async (event, file) =>
    currentSession().compile(text(file), (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send(IpcChannel.compileProgress, progress);
    }),
  );

  handle(IpcChannel.sourceAt, async (_event, rootFile, page, x, y) =>
    currentSession().sourceAt(text(rootFile), number(page), number(x), number(y)),
  );

  handle(IpcChannel.pdfAreaOf, async (_event, rootFile, file, line) =>
    currentSession().pdfAreaOf(text(rootFile), text(file), number(line)),
  );

  handle(IpcChannel.getSettings, async () => {
    const { compileDelayMs } = await readSettings();
    return { compileDelayMs };
  });

  handle(IpcChannel.saveSettings, async (_event, settings) => {
    const delay = number((settings as { compileDelayMs?: unknown } | null)?.compileDelayMs);
    await updateSettings({ compileDelayMs: delay });
  });

  handle(IpcChannel.getAiAppConfig, async () => aiAppConfig());

  handle(IpcChannel.showClaudeBundle, async () => showClaudeBundle());
}

/** Stops a running compile when the app quits. */
export function closeProject(): void {
  session?.close();
}
