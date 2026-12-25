/**
 * Tells the MCP server which folder is open in Reda and where the compiler is.
 *
 * The server is a separate program, started by an AI app. The Reda app writes this small
 * file whenever a folder is opened, and the server reads it again for every request, so
 * the assistant always works in the folder that the user sees.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** What the server needs to know. */
export interface AiConnection {
  /** Full path of the folder that is open in Reda, or was open last. */
  projectFolder: string;
  /** Full path of the Tectonic program that belongs to the installed app. */
  tectonicPath: string;
  /** The time limit for a compile that the user has chosen. */
  compileLimitMs?: number;
}

/** Name of the file, in the app's data folder. */
export const CONNECTION_FILE = 'ai-connection.json';

/**
 * Returns where the installed app keeps the file.
 *
 * This repeats Electron's rule for an app's data folder, because the server runs without
 * Electron and cannot ask it.
 */
export function defaultConnectionFile(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): string {
  const base =
    platform === 'win32'
      ? env['APPDATA'] || path.join(home, 'AppData', 'Roaming')
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : env['XDG_CONFIG_HOME'] || path.join(home, '.config');
  return path.join(base, 'Reda', CONNECTION_FILE);
}

/** Writes the file. */
export async function writeConnection(file: string, connection: AiConnection): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(connection, null, 2)}\n`);
}

/** Reads the file; anything missing or damaged is left out. */
export async function readConnection(file: string): Promise<Partial<AiConnection>> {
  try {
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown> | null;
    const { projectFolder, tectonicPath, compileLimitMs } = stored ?? {};
    return {
      ...(typeof projectFolder === 'string' && { projectFolder }),
      ...(typeof tectonicPath === 'string' && { tectonicPath }),
      ...(typeof compileLimitMs === 'number' && { compileLimitMs }),
    };
  } catch {
    return {};
  }
}
