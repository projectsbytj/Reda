import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { TextSearch } from '../search/findText.ts';
import { replaceInFiles, searchFiles } from './searchFiles.ts';

let folder: string;
let root: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-search-'));
  root = path.join(folder, 'project');
  fs.mkdirSync(path.join(root, 'ch'), { recursive: true });
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const write = (file: string, text: string | Buffer) =>
  fs.writeFileSync(path.join(root, file), text);
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const beam: TextSearch = { text: 'beam', matchCase: false, wholeWord: false };

it('finds a text in all files, and uses the text of the editor for the open one', async () => {
  write('main.tex', 'A beam.\r\nTwo beams.');
  write('ch/one.tex', 'nothing');
  write('old.tex', Buffer.from('b\xe5t beam', 'latin1'));
  const found = await searchFiles(root, beam, { file: 'ch/one.tex', text: 'Beam' });
  expect(found).toMatchObject({
    count: 3,
    files: [
      { file: 'ch/one.tex', count: 1, places: [{ line: 1, match: 'Beam' }] },
      {
        file: 'main.tex',
        count: 2,
        places: [{ line: 1 }, { line: 2, before: 'Two ', after: 's.' }],
      },
    ],
    unreadable: ['old.tex'],
  });
});

it('replaces everywhere, and keeps line endings, also mixed ones', async () => {
  const text = '\uFEFFA beam.\r\nTwo\nBeams.\r\n';
  write('main.tex', text);
  write('ch/one.tex', 'beam');
  const old = Buffer.from('b\xe5t beam', 'latin1');
  write('old.tex', old);
  fs.mkdirSync(path.join(folder, 'outside'));
  fs.writeFileSync(path.join(folder, 'outside/x.tex'), 'beam');
  fs.symlinkSync(path.join(folder, 'outside'), path.join(root, 'link'), 'junction');
  const { files } = await searchFiles(root, beam);
  // A dollar sign has no special meaning.
  expect(await replaceInFiles(root, beam, '$&', files)).toEqual(['ch/one.tex', 'main.tex']);
  expect(read('main.tex')).toBe('\uFEFFA $&.\r\nTwo\n$&s.\r\n');
  expect(fs.readFileSync(path.join(root, 'old.tex'))).toEqual(old);
  expect(fs.readFileSync(path.join(folder, 'outside/x.tex'), 'utf8')).toBe('beam');
});

it('changes nothing if another program was faster', async () => {
  write('main.tex', 'beam');
  write('ch/one.tex', 'beam');
  const { files } = await searchFiles(root, beam);
  const replace = (beforeChange?: () => Promise<void>) =>
    replaceInFiles(root, beam, 'rod', files, beforeChange);
  // Between the check and the writing: the first file gets its old text back.
  await expect(replace(async () => write('main.tex', 'beam, new'))).rejects.toThrow('meantime');
  expect(read('ch/one.tex')).toBe('beam');
  write('main.tex', 'beam beam');
  await expect(replace()).rejects.toThrow('meantime');
  expect(read('main.tex')).toBe('beam beam');
});
