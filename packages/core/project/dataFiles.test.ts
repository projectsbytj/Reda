/** Tests how data files get into a project. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addDataFile, readDataFile } from './dataFiles.ts';

let folder: string;
let root: string;
const BYTES = new TextEncoder().encode('a,b\n1,2\n');

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda data '));
  root = path.join(folder, 'project');
  fs.mkdirSync(path.join(root, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(root, 'main.tex'), '\\documentclass{article}\\begin{document}');
  fs.writeFileSync(path.join(root, 'raw', 'My run.csv'), BYTES);
  fs.writeFileSync(path.join(folder, 'My run.csv'), BYTES);
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

it('copies a file from elsewhere, and leaves one in the project where it is', async () => {
  const outside = path.join(folder, 'My run.csv');
  expect(await addDataFile(root, 'main.tex', 'My run.csv', outside, BYTES)).toBe('data/my-run.csv');
  const inside = path.join(root, 'raw', 'My run.csv');
  expect(await addDataFile(root, 'main.tex', 'My run.csv', inside, BYTES)).toBe('raw/My run.csv');
  expect(await addDataFile(root, 'main.tex', 'x.TSV', '', BYTES)).toBe('data/x.tsv');
});

it('refuses other files and names that LaTeX cannot read', async () => {
  await expect(addDataFile(root, 'main.tex', 'a.exe', '', BYTES)).rejects.toThrow('.csv');
  const bad = path.join(root, '50%.csv');
  fs.writeFileSync(bad, BYTES);
  await expect(addDataFile(root, 'main.tex', '50%.csv', bad, BYTES)).rejects.toThrow('Rename');
});

it('only reads data files in the project', async () => {
  expect(await readDataFile(root, 'main.tex', 'raw/My run.csv')).toBe('a,b\n1,2\n');
  expect(await readDataFile(root, 'main.tex', '../My run.csv')).toBeNull();
  expect(await readDataFile(root, 'main.tex', 'missing.csv')).toBeNull();
  expect(await readDataFile(root, 'main.tex', 'main.tex')).toBeNull();
});
