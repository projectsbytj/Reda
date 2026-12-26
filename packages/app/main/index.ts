/**
 * Starting point of the desktop app (Electron's "main process").
 *
 * This is the only part with full access to the computer. It opens the window and
 * answers requests from the interface. Logic belongs in @reda/core, not here.
 */

import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session } from 'electron';
import { TectonicAdapter, tectonicExecutablePath } from '@reda/core';
import { IpcChannel } from '../shared/api.ts';
import { APP_ORIGIN, registerAppScheme, serveInterface } from './appProtocol.ts';
import icon from '../resources/icon.png?asset';
import { documentArgument } from './documentArgument.ts';
import { closeProject, registerIpcHandlers, requestDocument } from './ipc.ts';
import { readSettings } from './settings.ts';
import { cancelRestart, quitOrUpdate, startUpdates } from './updates.ts';

/** How long the interface may take to save before the user is asked what to do. */
const SAVE_TIMEOUT_MS = 5000;
/** How long saving the last version may hold up the end of the program. */
const VERSION_TIMEOUT_MS = 10_000;
/** How often Reda tries to load its own page, and the pause before each new attempt. */
const LOAD_ATTEMPTS = 10;
const LOAD_PAUSE_MS = 200;
/** After this time without an interface, Reda loads the page again. */
const LOAD_TIMEOUT_MS = 10_000;

// During development electron-vite serves the page, so edits appear at once. The packaged
// app ignores this variable on purpose: otherwise anyone able to set it could load their
// own page into Reda.
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const origin = devUrl ? new URL(devUrl).origin : APP_ORIGIN;

/** Finds the bundled compiler, which is in another place in the packaged app. */
function tectonicPath(): string {
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'tectonic')
    : path.join(app.getAppPath(), '../../vendor/tectonic');
  return tectonicExecutablePath(root, process.platform, process.arch);
}

/** Opens the main window with Electron's security settings locked down. */
function createWindow(): void {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    // Stay hidden until the page is drawn, which avoids a white flash at startup.
    show: false,
    title: 'Reda',
    icon,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      // These are Electron's defaults, but they are written out because they are
      // design rule 5: a malicious document must never be able to reach the system.
      contextIsolation: true, // the page cannot tamper with the preload bridge
      nodeIntegration: false, // the page cannot use Node.js (files, programs)
      sandbox: true, // the operating system restricts the page's process
    },
  });

  window.once('ready-to-show', () => window.show());

  // The app is a single page, so it never needs to open another window or go to
  // another address. Blocking both stops a link in a document from replacing the UI.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  saveBeforeClosing(window);
  void loadInterface(window);
}

/**
 * Loads Reda's own page.
 *
 * Rarely, about once in a hundred starts in the tests, Electron reports ERR_UNEXPECTED although
 * the page is there, or the page stays empty. The window would then be useless, so Reda tries
 * again. A page that shows something is never loaded again, because it can have unsaved text.
 */
async function loadInterface(window: BrowserWindow): Promise<void> {
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let attempt = 1; attempt <= LOAD_ATTEMPTS && !window.isDestroyed(); attempt++) {
    const loading = window
      .loadURL(devUrl ?? `${APP_ORIGIN}/index.html`)
      .then(() => true)
      .catch((error: unknown) => {
        console.error(`Loading the interface, attempt ${attempt}`, error);
        return false;
      });
    const isLoaded = await Promise.race([loading, pause(LOAD_TIMEOUT_MS)]);
    // A little longer every time, in case the computer is busy.
    await pause(LOAD_PAUSE_MS * attempt);
    // The window shows Chromium's error page now. Asking that page would only take time, because
    // it does not always answer.
    if (isLoaded === false) continue;
    if (window.isDestroyed() || (await hasInterface(window))) return;
    console.error(`The interface is empty after attempt ${attempt}`);
  }
}

/** True when React has drawn something in the page. */
async function hasInterface(window: BrowserWindow): Promise<boolean> {
  const check = window.webContents
    .executeJavaScript('(document.getElementById("root")?.childElementCount ?? 0) > 0')
    .then(Boolean, () => false);
  // A page that is still loading does not answer.
  return Promise.race([
    check,
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)),
  ]);
}

/**
 * Holds the window open until the interface has saved the last edits.
 *
 * Text typed in the last seconds before closing is not saved yet, because saving waits
 * for the countdown.
 */
function saveBeforeClosing(window: BrowserWindow): void {
  let waiting = false;

  const askToDiscard = () => {
    waiting = false;
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      message: 'Your last edits could not be saved.',
      detail: 'If you close Reda now, they are lost.',
      buttons: ['Keep Reda open', 'Close without saving'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) window.destroy();
    else cancelRestart();
  };

  window.on('close', (event) => {
    // A page that crashed or never loaded has nothing to save and cannot answer.
    if (window.webContents.isCrashed() || window.webContents.isLoading()) return;
    event.preventDefault();
    if (waiting) return;
    waiting = true;
    const timeout = setTimeout(() => {
      ipcMain.removeAllListeners(IpcChannel.readyToClose);
      askToDiscard();
    }, SAVE_TIMEOUT_MS);
    ipcMain.once(IpcChannel.readyToClose, (_event, saved: unknown) => {
      clearTimeout(timeout);
      if (saved !== true) return askToDiscard();
      // The document is saved. The last version of the history can take a moment with many
      // images, so the window disappears first.
      window.hide();
      const limit = new Promise((resolve) => setTimeout(resolve, VERSION_TIMEOUT_MS));
      void Promise.race([closeProject(), limit]).finally(() => window.destroy());
    });
    window.webContents.send(IpcChannel.beforeClose);
  });
}

/** Opens Reda. */
function start(): void {
  registerAppScheme();

  const file = documentArgument(process.argv.slice(1), process.cwd());
  if (file) requestDocument(file);

  // Reda was started again, for example by a double-click on a document. That second copy
  // has ended itself, and this window takes over.
  app.on('second-instance', (_event, args, folder) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window?.isMinimized()) window.restore();
    window?.focus();
    const requested = documentArgument(args.slice(1), folder);
    if (requested) requestDocument(requested, window);
  });

  // A callback instead of a top-level "await": Electron finishes loading this file before
  // it reports that it is ready, so waiting here could block the startup forever.
  void app.whenReady().then(() => {
    // Reda needs no camera, microphone, location or similar. Copying text is the only
    // permission it uses.
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(permission === 'clipboard-sanitized-write');
    });

    // Electron's standard menu has developer commands such as Reload, which would throw
    // away unsaved text. It is only useful during development.
    if (app.isPackaged) Menu.setApplicationMenu(null);

    serveInterface(path.join(import.meta.dirname, '../renderer'));
    registerIpcHandlers({
      compiler: new TectonicAdapter(tectonicPath()),
      tectonicPath: tectonicPath(),
      trustedOrigin: origin,
    });
    // Before the window opens, so that it does not change colour while the user looks at it.
    void readSettings().then(({ theme }) => {
      nativeTheme.themeSource = theme;
      createWindow();
      void startUpdates();
    });
  });

  app.on('will-quit', () => void closeProject());

  // Closing the window ends the program, as users expect on Windows and Ubuntu.
  app.on('window-all-closed', quitOrUpdate);
}

// Windows shows the taskbar button and the shortcut as one program because of this name.
// It must be the appId in electron-builder.yml.
app.setAppUserModelId('io.github.projectsbytj.reda');

// Two copies of Reda would overwrite each other's settings. During development, a second
// copy is wanted, next to the installed one.
if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit();
else start();
