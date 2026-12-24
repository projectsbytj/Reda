import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ValueChange } from '../latex/values.ts';
import { changeValue } from './changeValue.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-values-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (file: string, text: string) => fs.writeFileSync(path.join(root, file), text);
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const MAIN =
  '\\documentclass{article}\r\n\\begin{document}\r\n\\input{part}\r\n\\end{document}\r\n';
const CHANGE: ValueChange = {
  kind: 'set',
  value: { name: 'max load', command: 'maxLoad', number: '5', unit: 'kN' },
};

it('creates the file, and leaves the open main document to the editor', async () => {
  write('main.tex', MAIN);
  write('part.tex', 'Text');
  expect(await changeValue(root, 'main.tex', CHANGE)).toEqual({ mustInclude: true });
  expect(read('values.tex')).toContain('\\newcommand{\\maxLoad}{\\qty{5}{\\kilo\\newton}}');
  expect(read('main.tex')).toBe(MAIN);
});

it('changes the main document if another file is open, once', async () => {
  write('main.tex', MAIN);
  write('part.tex', 'Text');
  expect(await changeValue(root, 'part.tex', CHANGE)).toEqual({ mustInclude: false });
  const expected = MAIN.replace('\\begin{document}', '\\input{values}\r\n\\begin{document}');
  expect(read('main.tex')).toBe(expected);
  await changeValue(root, 'part.tex', { kind: 'remove', command: 'maxLoad' });
  expect(read('values.tex')).not.toContain('maxLoad');
  expect(read('main.tex')).toBe(expected);
});

it('does not touch a file with the same name for something else', async () => {
  write('main.tex', MAIN);
  write('part.tex', 'Text');
  write('values.tex', 'A chapter about values.');
  await expect(changeValue(root, 'main.tex', CHANGE)).rejects.toThrow('something else');
  expect(read('values.tex')).toBe('A chapter about values.');
});
