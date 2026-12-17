/**
 * Says which Tectonic version Reda uses and where its executable is stored.
 *
 * This lives in core because several programs need the same answer: the download
 * script, the desktop app and (in Phase 2) the MCP server.
 */

import path from 'node:path';

/**
 * The pinned Tectonic version. When changing it, also update the download list and
 * checksums in scripts/fetch-tectonic.mjs and the entry in docs/DECISIONS.md.
 */
export const TECTONIC_VERSION = '0.17.0';

/**
 * Names the folder for one kind of computer, e.g. "win32-x64" or "linux-x64".
 *
 * These are Node.js's own names. electron-builder uses the same ones, so its
 * configuration can find the right folder without a translation table.
 */
export function tectonicPlatformKey(platform: string, arch: string): string {
  return `${platform}-${arch}`;
}

/**
 * Builds the full path of the Tectonic executable.
 *
 * @param root Folder that holds one subfolder per platform: vendor/tectonic during
 *   development. It is a parameter because an installed app keeps it elsewhere.
 * @param platform Operating system name, normally process.platform.
 * @param arch Processor type, normally process.arch.
 */
export function tectonicExecutablePath(root: string, platform: string, arch: string): string {
  // Only Windows puts ".exe" at the end of program names.
  const fileName = platform === 'win32' ? 'tectonic.exe' : 'tectonic';
  return path.join(root, tectonicPlatformKey(platform, arch), fileName);
}
