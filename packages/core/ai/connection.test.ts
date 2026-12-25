/**
 * Tests the file that tells the MCP server which folder is open.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultConnectionFile, readConnection, writeConnection } from './connection.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-connection-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('connection file', () => {
  it('returns what was written', async () => {
    const file = path.join(folder, 'new', 'connection.json');
    const connection = {
      projectFolder: '/home/me/report',
      tectonicPath: '/opt/tectonic',
      compileLimitMs: 300_000,
    };
    await writeConnection(file, connection);
    expect(await readConnection(file)).toEqual(connection);
  });

  it('survives a missing or damaged file', async () => {
    expect(await readConnection(path.join(folder, 'missing.json'))).toEqual({});
    for (const content of ['{"projectFo', 'null', '{"projectFolder": 5}']) {
      const file = path.join(folder, 'damaged.json');
      fs.writeFileSync(file, content);
      expect(await readConnection(file)).toEqual({});
    }
  });

  it('is in the data folder of the installed app', () => {
    const home = path.join('home', 'me');
    expect(defaultConnectionFile('win32', { APPDATA: 'Roaming' }, home)).toBe(
      path.join('Roaming', 'Reda', 'ai-connection.json'),
    );
    expect(defaultConnectionFile('linux', {}, home)).toBe(
      path.join(home, '.config', 'Reda', 'ai-connection.json'),
    );
  });
});
