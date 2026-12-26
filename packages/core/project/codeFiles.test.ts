/** Tests how files with program code get into a project, and how they are read. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addCodeFile, readCodeFile, usedCodeFiles } from './codeFiles.ts';
import { decodeCode } from './codeText.ts';
import { watchProject } from './watchProject.ts';

let folder: string;
let root: string;
const utf8 = (text: string) => new TextEncoder().encode(text);
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda code '));
  root = path.join(folder, 'project');
  fs.mkdirSync(path.join(root, 'report'), { recursive: true });
  fs.writeFileSync(path.join(root, 'report', 'main.tex'), '\\documentclass{article}');
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

const add = (name: string, bytes: Uint8Array, source = '') =>
  addCodeFile(root, 'report/main.tex', name, source, bytes);

it('copies a file from elsewhere, with a name that LaTeX and Matlab can use', async () => {
  const added = await add('Beam_Bending (1).m', utf8('% 5 kΩ\r\nx = 1;\r\n'));
  expect(added).toEqual({
    path: 'code/Beam_Bending-1.m',
    isCopy: true,
    isConverted: false,
    isUnreadable: false,
    hasWideCharacters: true,
    lineCount: 2,
  });
  expect(read('report/code/Beam_Bending-1.m')).toBe('% 5 kΩ\r\nx = 1;\r\n');
});

it('never replaces a file, and uses the same one again', async () => {
  expect((await add('run.py', utf8('a'))).path).toBe('code/run.py');
  expect((await add('run.py', utf8('b'))).path).toBe('code/run-2.py');
  expect((await add('run.py', utf8('a'))).path).toBe('code/run.py');
  expect((await add('run.m', utf8('c'))).path).toBe('code/run.m');
  expect(read('report/code/run.py')).toBe('a');
});

it('leaves a file in the project where it is', async () => {
  const file = path.join(root, 'src', 'My tool.PY');
  fs.mkdirSync(path.dirname(file));
  const old = Uint8Array.from([0x23, 0xb5, 0x0a]);
  fs.writeFileSync(file, old);
  expect(await add('My tool.PY', old, file)).toMatchObject({
    path: '../src/My tool.PY',
    isCopy: false,
    isUnreadable: true,
  });
  fs.writeFileSync(path.join(root, 'a%b.py'), 'x');
  await expect(add('a%b.py', utf8('x'), path.join(root, 'a%b.py'))).rejects.toThrow('Rename');
});

it('saves the copy of an old file as UTF-8', async () => {
  // "% 20 °C, 3 µm" in Windows-1252, with Windows line endings.
  const bytes = Uint8Array.from([0x25, 0x20, 0xb0, 0x43, 0x20, 0xb5, 0x6d, 0x0d, 0x0a]);
  const added = await add('old.m', bytes);
  expect(added).toMatchObject({ isConverted: true, isUnreadable: false });
  expect(read(`report/${added.path}`)).toBe('% °C µm\r\n');
});

it('refuses programs, other files and huge files', async () => {
  await expect(add('a.exe', utf8('x'))).rejects.toThrow('does not know');
  await expect(add('a.py', Uint8Array.from([1, 0, 2]))).rejects.toThrow('not a text file');
  await expect(add('a.py', new Uint8Array(5_000_001))).rejects.toThrow('5 MB');
  expect(fs.existsSync(path.join(root, 'report', 'code'))).toBe(false);
});

it('reads the lines that a card shows', async () => {
  const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
  fs.mkdirSync(path.join(root, 'report', 'code'));
  fs.writeFileSync(path.join(root, 'report/code/a.c'), `${lines.join('\r\n')}\r\n`);
  const readLines = (...range: [number?, (number | null)?]) =>
    readCodeFile(root, 'report/main.tex', 'code/a.c', ...range);
  expect(await readLines()).toEqual({
    status: 'found',
    file: 'report/code/a.c',
    lines: lines.slice(0, 12),
    lineCount: 40,
  });
  expect(await readLines(39)).toMatchObject({ lines: ['line 39', 'line 40'] });
  expect(await readLines(3, 4)).toMatchObject({ lines: ['line 3', 'line 4'] });
  expect(await readLines(50, 60)).toMatchObject({ lines: [], lineCount: 40 });
  fs.writeFileSync(path.join(root, 'report/code/a.c'), '');
  expect(await readLines()).toMatchObject({ lines: [], lineCount: 0 });
});

it('reads only files in the project', async () => {
  fs.writeFileSync(path.join(folder, 'secret.py'), 'x');
  const status = async (file: string) => (await readCodeFile(root, 'report/main.tex', file)).status;
  expect(await status('../../secret.py')).toBe('outside');
  expect(await status('nix.py')).toBe('missing');
  expect(await status('.')).toBe('missing');
  fs.symlinkSync(path.join(folder, 'secret.py'), path.join(root, 'link.py'));
  expect(await status('../link.py')).toBe('outside');
});

it('knows how a file is saved', () => {
  expect(decodeCode(Uint8Array.from([0xff, 0xfe, 0x61, 0x00]))).toEqual({
    text: 'a',
    encoding: 'utf-16',
  });
  expect(decodeCode(utf8('\uFEFFa\rb'))).toEqual({ text: 'a\nb', encoding: 'utf-8' });
});

it('finds the code that the documents print', () => {
  const main = '\\documentclass{article}\\lstinputlisting{code/a.m}\\input{part}';
  expect(
    usedCodeFiles([
      { file: 'report/main.tex', text: main },
      { file: 'report/part.tex', text: '\\lstinputlisting{../src/b.py}\\lstinputlisting{x.exe}' },
      { file: 'x.tex', text: '\\lstinputlisting{../../c.py}\\lstinputlisting{.git/d.py}' },
    ]),
  ).toEqual(expect.arrayContaining(['report/code/a.m', 'src/b.py']));
  expect(usedCodeFiles([{ file: 'a.tex', text: '\\lstinputlisting{../c.py}' }])).toEqual([]);
});

it('watches files with program code', async () => {
  fs.writeFileSync(path.join(root, 'run.py'), 'a');
  let stop = () => {};
  const changed = new Promise<string[]>((resolve) => {
    stop = watchProject(root, resolve);
  });
  // The watcher first has to look at the folder.
  const timer = setInterval(() => fs.appendFileSync(path.join(root, 'run.py'), 'b'), 400);
  try {
    expect((await changed).map((file) => path.basename(file))).toEqual(['run.py']);
  } finally {
    clearInterval(timer);
    stop();
  }
});
