/**
 * Tests that new files only appear where they should, and never replace anything.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFile } from './createFile.ts';

let folder: string;
let root: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-create-'));
  root = path.join(folder, 'project');
  fs.mkdirSync(root);
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('createFile', () => {
  it('creates a file and its folders', async () => {
    expect(await createFile(root, 'chapters\\new\\one.tex', 'Hi\r\n')).toBe('chapters/new/one.tex');
    expect(fs.readFileSync(path.join(root, 'chapters/new/one.tex'), 'utf8')).toBe('Hi\n');
  });

  it('never replaces a file', async () => {
    fs.writeFileSync(path.join(root, 'main.tex'), 'mine');
    await expect(createFile(root, 'main.tex', 'x')).rejects.toThrow(/already exists/);
    expect(fs.readFileSync(path.join(root, 'main.tex'), 'utf8')).toBe('mine');
  });

  it.each([
    ['../outside.tex', /outside/],
    ['/outside.tex', /outside/],
    ['run.bat', /not a LaTeX file/],
    ['main.tex:hidden.tex', /character/],
    ['.git/x.tex', /hidden/],
  ])('refuses %s', async (file, message) => {
    await expect(createFile(root, file, 'x')).rejects.toThrow(message);
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('refuses a linked folder that leads outside', async () => {
    const outside = path.join(folder, 'outside');
    fs.mkdirSync(outside);
    // A "junction" is the kind of folder link that Windows allows without special rights.
    fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
    await expect(createFile(root, 'link/new/x.tex', 'x')).rejects.toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});
