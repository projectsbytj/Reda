import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { documentArgument } from './documentArgument.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda argument '));
const file = path.join(folder, 'my paper.TEX');
fs.writeFileSync(file, '');
fs.mkdirSync(path.join(folder, 'folder.tex'));
afterAll(() => fs.rmSync(folder, { recursive: true }));

it.each([
  { args: [file], found: file },
  { args: ['--flag', 'my paper.TEX'], found: file },
  { args: ['missing.tex', 'my paper.TEX'], found: file },
  { args: ['folder.tex'], found: null },
  { args: ['.', '--file=my paper.TEX', 'notes.txt'], found: null },
  { args: [], found: null },
])('finds $found in $args', ({ args, found }) => {
  expect(documentArgument(args, folder)).toBe(found);
});
