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
import { ProjectFileError, type CompilerAdapter } from '@reda/core';
import { IpcChannel, type IpcAnswer, type Project } from '../shared/api.ts';
import { ProjectSession } from './projectSession.ts';
import { readSettings, updateSettings } from './settings.ts';

let session: ProjectSession | null = null;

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

/** Replaces the open project and remembers it for the next start. */
async function openFolder(
  folder: string,
  compiler: CompilerAdapter,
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
  return project;
}

/**
 * Registers every request handler. Call once, before the window opens.
 *
 * @param compiler The LaTeX compiler to use.
 * @param trustedOrigin Address of Reda's own page; requests from elsewhere are refused.
 */
export function registerIpcHandlers(compiler: CompilerAdapter, trustedOrigin: string): void {
  /** Registers one handler and turns its result or error into an IpcAnswer. */
  function handle<T>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T>,
  ): void {
    ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<IpcAnswer<T>> => {
      if (!event.senderFrame?.url.startsWith(`${trustedOrigin}/`)) {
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
    return choice.filePaths[0] ? openFolder(choice.filePaths[0], compiler, event.sender) : null;
  });

  handle(IpcChannel.reopenLastFolder, async (event) => {
    const { lastFolder } = await readSettings();
    if (!lastFolder) return null;
    // The folder may have been moved or deleted since; then start without one.
    return openFolder(lastFolder, compiler, event.sender).catch(() => null);
  });

  handle(IpcChannel.readFile, async (_event, file) => currentSession().readFile(text(file)));

  handle(IpcChannel.saveFile, async (_event, file, content, overwrite) =>
    currentSession().saveFile(text(file), text(content), overwrite === true),
  );

  handle(IpcChannel.changedText, async (_event, file) => currentSession().changedText(text(file)));

  handle(IpcChannel.acceptChange, async (_event, file, content) =>
    currentSession().acceptChange(text(file), text(content)),
  );

  handle(IpcChannel.compile, async (event, file) =>
    currentSession().compile(text(file), (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send(IpcChannel.compileProgress, progress);
    }),
  );

  handle(IpcChannel.getSettings, async () => {
    const { compileDelayMs } = await readSettings();
    return { compileDelayMs };
  });

  handle(IpcChannel.saveSettings, async (_event, settings) => {
    const delay = (settings as { compileDelayMs?: unknown } | null)?.compileDelayMs;
    if (typeof delay !== 'number') throw new TypeError('Expected a number');
    await updateSettings({ compileDelayMs: delay });
  });
}

/** Stops a running compile when the app quits. */
export function closeProject(): void {
  session?.close();
}
