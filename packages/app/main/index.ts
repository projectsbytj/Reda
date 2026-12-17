/**
 * Starting point of the desktop app (Electron's "main process").
 *
 * This is the only part with full access to the computer. It opens the window and
 * answers requests from the interface. Logic belongs in @reda/core, not here.
 */

import path from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import { registerIpcHandlers } from './ipc.ts';

/** Opens the main window with Electron's security settings locked down. */
function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 400,
    // Stay hidden until the page is drawn, which avoids a white flash at startup.
    show: false,
    title: 'Reda',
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

  // During development electron-vite serves the page, so edits appear at once.
  // The packaged app loads the built file, and ignores the variable on purpose:
  // otherwise anyone able to set it could load their own page into Reda.
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) {
    void window.loadURL(devUrl);
  } else {
    void window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  }
}

// A callback instead of a top-level "await": Electron finishes loading this file before
// it reports that it is ready, so waiting here could block the startup forever.
void app.whenReady().then(() => {
  // Reda needs no camera, microphone, location or similar, so refuse every request.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });

  registerIpcHandlers();
  createWindow();
});

// Closing the window ends the program, as users expect on Windows and Ubuntu.
app.on('window-all-closed', () => app.quit());
