/**
 * Helps the user connect an AI app to Reda's MCP server.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import { CONNECTION_FILE, writeConnection } from '@reda/core';
import { readSettings } from './settings.ts';

/** Folder with the built server, which is in another place in the packaged app. */
function serverFolder(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'mcp')
    : path.join(app.getAppPath(), '../mcp/dist');
}

/**
 * Returns the settings that most AI apps ask for, as JSON.
 *
 * Reda's own program runs the server: with ELECTRON_RUN_AS_NODE, Electron behaves like
 * Node.js, so the user does not have to install Node.js.
 */
export function aiAppConfig(): string {
  const server = {
    command: process.execPath,
    args: [path.join(serverFolder(), 'bundle', 'server', 'index.mjs')],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  };
  return JSON.stringify({ mcpServers: { reda: server } }, null, 2);
}

/**
 * Shows the bundle for Claude Desktop in the file manager.
 *
 * Opening it directly would be shorter, but the Windows Store version and the Linux
 * version of Claude Desktop do not tell the system that they can open .mcpb files.
 */
export function showClaudeBundle(): void {
  const bundle = path.join(serverFolder(), 'reda.mcpb');
  if (!fs.existsSync(bundle)) throw new Error(`The file is missing: ${bundle}`);
  shell.showItemInFolder(bundle);
}

/** Tells the MCP server which folder is open now, and how long a compile may take. */
export async function shareFolder(projectFolder: string, tectonicPath: string): Promise<void> {
  const file = path.join(app.getPath('userData'), CONNECTION_FILE);
  const { compileLimitMs } = await readSettings();
  await writeConnection(file, { projectFolder, tectonicPath, compileLimitMs });
}
