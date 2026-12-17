/**
 * Downloads the pinned Tectonic compiler for this computer into vendor/tectonic/.
 *
 * Run with: npm run fetch-tectonic
 *
 * The file comes from Tectonic's official GitHub releases. Its SHA-256 checksum (a
 * fingerprint of the contents) must match the one written below BEFORE anything is
 * unpacked, so a damaged or swapped download is never run.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  TECTONIC_VERSION,
  tectonicExecutablePath,
  tectonicPlatformKey,
} from '../packages/core/compiler/tectonicLocation.ts';

// One entry per supported computer. The checksums are the ones GitHub publishes for
// the release files. Linux uses the "musl" build because it contains everything it
// needs, so it does not depend on which libraries a distribution has installed.
const DOWNLOADS = {
  'win32-x64': {
    file: `tectonic-${TECTONIC_VERSION}-x86_64-pc-windows-msvc.zip`,
    sha256: 'f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f',
  },
  'linux-x64': {
    file: `tectonic-${TECTONIC_VERSION}-x86_64-unknown-linux-musl.tar.gz`,
    sha256: '8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7',
  },
};

const vendorRoot = path.join(import.meta.dirname, '..', 'vendor', 'tectonic');
const platformKey = tectonicPlatformKey(process.platform, process.arch);
const executable = tectonicExecutablePath(vendorRoot, process.platform, process.arch);

/** Asks the installed executable for its version; returns null if it is missing. */
function installedVersion() {
  try {
    const output = execFileSync(executable, ['--version'], { encoding: 'utf8' });
    // The output looks like "tectonic 0.17.0"; newer builds may add text after it.
    return /\d+\.\d+\.\d+/.exec(output)?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Downloads, checks and unpacks Tectonic. */
async function main() {
  const download = DOWNLOADS[platformKey];
  if (!download) {
    throw new Error(
      `No Tectonic download is listed for ${platformKey}. Supported: ${Object.keys(DOWNLOADS).join(', ')}`,
    );
  }
  if (installedVersion() === TECTONIC_VERSION) {
    console.log(`Tectonic ${TECTONIC_VERSION} is already in ${path.dirname(executable)}`);
    return;
  }

  // The release is tagged "tectonic@0.17.0"; %40 is the @ sign written for a URL.
  const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/${download.file}`;
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());

  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== download.sha256) {
    throw new Error(
      `Checksum mismatch, nothing was installed.\n  expected ${download.sha256}\n  received ${actual}`,
    );
  }
  console.log(`Checksum OK (${(archive.length / 1e6).toFixed(1)} MB)`);

  const targetDir = path.dirname(executable);
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reda-tectonic-'));
  try {
    const archivePath = path.join(tempDir, download.file);
    await fs.writeFile(archivePath, archive);
    await fs.mkdir(targetDir, { recursive: true });

    // Windows includes a tar that also opens .zip files. Its full path is needed
    // because inside Git Bash plain "tar" is a different program that cannot.
    const tar =
      process.platform === 'win32'
        ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
        : 'tar';
    execFileSync(tar, ['-xf', archivePath, '-C', targetDir], { stdio: 'inherit' });
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  if (installedVersion() !== TECTONIC_VERSION) {
    throw new Error(`Unpacked, but ${executable} does not report version ${TECTONIC_VERSION}`);
  }
  console.log(`Tectonic ${TECTONIC_VERSION} is ready: ${executable}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
