/**
 * Tests that Reda never silently overwrites what another program wrote.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TrackedFiles } from './trackedFiles.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-tracked-'));
const file = path.join(folder, 'main.tex');
let files: TrackedFiles;

const onDisk = () => fs.readFileSync(file, 'utf8');

beforeEach(async () => {
  fs.writeFileSync(file, 'one\r\n');
  files = new TrackedFiles();
  await files.read(file);
});
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('TrackedFiles', () => {
  it('saves several times in a row and keeps the line endings', async () => {
    expect(await files.save(file, 'two\n')).toEqual({ saved: true });
    expect(await files.save(file, 'three\n')).toEqual({ saved: true });
    expect(onDisk()).toBe('three\r\n');
    expect(await files.changedText(file)).toBeNull();
  });

  it('does not overwrite a change by another program', async () => {
    fs.writeFileSync(file, 'theirs\r\n');
    expect(await files.changedText(file)).toBe('theirs\n');
    expect(await files.save(file, 'mine\n')).toEqual({ saved: false, diskText: 'theirs\n' });
    expect(onDisk()).toBe('theirs\r\n');
  });

  it('overwrites after the user decided to', async () => {
    fs.writeFileSync(file, 'theirs\r\n');
    expect(await files.save(file, 'mine\n', true)).toEqual({ saved: true });
    expect(onDisk()).toBe('mine\r\n');
  });

  it('reports a deleted file and can create it again', async () => {
    fs.rmSync(file);
    expect(await files.save(file, 'mine\n')).toEqual({ saved: false, diskText: null });
    expect(await files.save(file, 'mine\n', true)).toEqual({ saved: true });
    expect(onDisk()).toBe('mine\r\n');
  });

  it('saves normally after the change was accepted', async () => {
    fs.writeFileSync(file, 'theirs\r\n');
    files.accept(file, 'theirs\n');
    expect(await files.changedText(file)).toBeNull();
    expect(await files.save(file, 'mine\n')).toEqual({ saved: true });
  });
});
