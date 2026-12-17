/**
 * Serves the interface under its own address, app://reda/, in the packaged app.
 *
 * Loading the page as a plain file (file://) would give it more rights than it needs and
 * block the background worker that reads PDFs. With its own address it behaves like a
 * normal, isolated web page that can only load files from Reda's interface folder.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { protocol } from 'electron';

const SCHEME = 'app';
/** Address of the packaged interface. */
export const APP_ORIGIN = `${SCHEME}://reda`;

/** File types the interface consists of. Browsers refuse scripts without the right type. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
};

/** Announces the address to Electron. Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/**
 * Starts serving the interface.
 *
 * @param folder The built interface, out/renderer.
 */
export function serveInterface(folder: string): void {
  protocol.handle(SCHEME, async (request) => {
    const { pathname } = new URL(request.url);
    const file = path.join(folder, decodeURIComponent(pathname));
    // Never serve anything outside the interface folder.
    if (!file.startsWith(folder + path.sep)) return new Response(null, { status: 403 });
    try {
      return new Response(new Uint8Array(await fs.readFile(file)), {
        headers: {
          'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
