/**
 * Tests that renaming, copying and deleting files changes the lines that name them, and nothing
 * else.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findFileUses } from './fileUses.ts';
import { checkFileName, deleteFile, duplicateFile, renameFile } from './manageFiles.ts';

let folder: string;
let root: string;
beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda-manage-')));
  root = path.join(folder, 'project');
  fs.mkdirSync(root);
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const write = (file: string, content: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
};
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file: string) => fs.existsSync(path.join(root, file));
const linesOf = async (file: string) =>
  (await findFileUses(root, file)).uses.map((use) => `${use.file}:${use.line} ${use.text}`);
const rename = async (file: string, name: string) =>
  renameFile(root, file, name, { seen: (await findFileUses(root, file)).uses });

const MAIN = `\uFEFF% !TEX root = main.tex\r
\\documentclass{report}\r
\\begin{document}\r
\\include{chapters/one}\r
\\input{chapters/two.tex} % \\input{chapters/one}\n\\bibliography{refs}\r
\\end{document}\r
`;

describe('renameFile', () => {
  it('changes every line that names the file, and keeps all other characters', async () => {
    write('main.tex', MAIN);
    write('chapters/one.tex', '% !TEX root = ../main.tex\nOne');
    // From the folder of the main document, not from its own.
    write('chapters/two.tex', '\\input{chapters/one}\n\\input{one}\n');
    write('refs.bib', '');
    expect(await linesOf('chapters/one.tex')).toEqual([
      'chapters/two.tex:1 \\input{chapters/one}',
      'main.tex:4 \\include{chapters/one}',
    ]);
    const beforeChange = vi.fn(async () => expect(exists('chapters/one.tex')).toBe(true));
    const { uses } = await findFileUses(root, 'chapters/one.tex');
    const result = await renameFile(root, 'chapters/one.tex', 'beams', {
      seen: uses,
      beforeChange,
    });
    expect(beforeChange).toHaveBeenCalledOnce();
    expect(result.file).toBe('chapters/beams.tex');
    expect(result.changed.sort()).toEqual([
      'chapters/beams.tex',
      'chapters/one.tex',
      'chapters/two.tex',
      'main.tex',
    ]);
    expect(exists('chapters/one.tex')).toBe(false);
    expect(read('chapters/two.tex')).toBe('\\input{chapters/beams}\n\\input{one}\n');
    // The comment, the mixed line endings and the mark at the start stay.
    expect(read('main.tex')).toBe(
      MAIN.replace('\\include{chapters/one}', '\\include{chapters/beams}'),
    );

    await rename('refs.bib', 'sources.bib');
    expect(read('main.tex')).toContain('\\bibliography{sources}\r\n');
    await rename('main.tex', 'thesis');
    expect(read('thesis.tex')).toContain('\uFEFF% !TEX root = thesis.tex\r\n');
    expect(read('chapters/beams.tex')).toBe('% !TEX root = ../thesis.tex\nOne');
  });

  it('refuses a name that exists, also with other capitals, and changes only capitals', async () => {
    write('main.tex', '\\documentclass{article}\n\\input{one}');
    write('one.tex', 'One');
    write('two.tex', 'Two');
    await expect(rename('one.tex', 'two')).rejects.toThrow('two.tex already exists');
    await expect(rename('one.tex', 'TWO.tex')).rejects.toThrow('two.tex already exists');
    expect(read('two.tex')).toBe('Two');
    await rename('one.tex', 'One');
    expect(fs.readdirSync(root).sort()).toEqual(['One.tex', 'main.tex', 'two.tex']);
    expect(read('main.tex')).toContain('\\input{One}');
  });

  it('leaves files that are not UTF-8 alone, and says so', async () => {
    const old = Buffer.from('b\xe5t \\input{one}', 'latin1');
    write('main.tex', '\\documentclass{article}\n\\input{old}');
    write('old.tex', old);
    write('one.tex', 'One');
    const { uses } = await findFileUses(root, 'one.tex');
    expect(uses).toMatchObject([{ file: 'old.tex', canChange: false }]);
    await rename('one.tex', 'two');
    expect(fs.readFileSync(path.join(root, 'old.tex'))).toEqual(old);
    // Its own contents do not matter for its name.
    await rename('old.tex', 'older');
    expect(fs.readFileSync(path.join(root, 'older.tex'))).toEqual(old);
  });

  it('changes nothing if the lines are not the ones that the user has seen', async () => {
    write('main.tex', '\\documentclass{article}\n\\input{one}');
    write('one.tex', 'One');
    await expect(renameFile(root, 'one.tex', 'two', { seen: [] })).rejects.toThrow('meantime');
    expect(exists('one.tex')).toBe(true);
    // Another program changes the document at the last moment.
    const { uses } = await findFileUses(root, 'one.tex');
    const beforeChange = async () => write('main.tex', 'Something else');
    await expect(renameFile(root, 'one.tex', 'two', { seen: uses, beforeChange })).rejects.toThrow(
      'meantime',
    );
    expect(fs.readdirSync(root).sort()).toEqual(['main.tex', 'one.tex']);
    expect(read('main.tex')).toBe('Something else');
  });

  it('refuses links and places outside the project', async () => {
    fs.writeFileSync(path.join(folder, 'secret.tex'), 'x');
    write('main.tex', '\\documentclass{article}');
    fs.mkdirSync(path.join(folder, 'outside'));
    fs.writeFileSync(path.join(folder, 'outside', 'a.tex'), 'x');
    fs.symlinkSync(path.join(folder, 'outside'), path.join(root, 'link'), 'junction');
    await expect(rename('../secret.tex', 'x')).rejects.toThrow('outside');
    await expect(rename('link/a.tex', 'x')).rejects.toThrow('is a link');
    await expect(rename('gone.tex', 'x')).rejects.toThrow('does not exist');
    if (process.platform === 'win32') return;
    fs.symlinkSync(path.join(root, 'main.tex'), path.join(root, 'same.tex'));
    await expect(duplicateFile(root, 'same.tex')).rejects.toThrow('is a link');
  });

  it('keeps the name of the file with the values', async () => {
    write('values.tex', '\\newcommand{\\maxLoad}{\\qty{5}{\\newton}}');
    await expect(rename('values.tex', 'numbers')).rejects.toThrow('keeps the values');
    write('values.tex', 'A chapter about values.');
    expect((await rename('values.tex', 'numbers')).file).toBe('numbers.tex');
  });
});

describe('checkFileName', () => {
  it.each([
    ['one', '.tex', 'one.tex'],
    [' v1.2 ', '.tex', 'v1.2.tex'],
    ['One.TEX', '.tex', 'One.TEX'],
    ['kapitel-ö', '.tex', 'kapitel-ö.tex'],
    ['two words', '.tex', 'two words.tex'],
    ['console', '.tex', 'console.tex'],
  ])('accepts "%s"', (typed, ending, expected) => {
    expect(checkFileName(typed, ending)).toBe(expected);
  });

  it.each([
    ['', 'Type a name'],
    ['.tex', 'Type a name'],
    ['../one', 'Type only a name'],
    ['a\\b', 'Type only a name'],
    ['one.bib', 'must end with .tex'],
    ['a:b', 'cannot contain :'],
    ['50%', 'cannot contain %'],
    ['a,b', 'cannot contain ,'],
    ['.hidden', 'cannot start with a dot'],
    ['one.', 'a dot or a space before'],
    ['one .tex', 'a dot or a space before'],
    ['con', 'Windows does not allow'],
    ['AUX.old', 'Windows does not allow'],
    ['x'.repeat(121), 'at most 120'],
  ])('refuses "%s"', (typed, message) => {
    expect(() => checkFileName(typed, '.tex')).toThrow(message);
  });

  it('refuses a space in the name of a list of references', () => {
    expect(() => checkFileName('my refs', '.bib')).toThrow('list of references');
  });
});

describe('duplicateFile', () => {
  it('copies the bytes under a free name, which never becomes the main document', async () => {
    const bytes = Buffer.from('b\xe5t', 'latin1');
    write('ch/one.tex', bytes);
    expect(await duplicateFile(root, 'ch/one.tex')).toBe('ch/one-copy.tex');
    expect(await duplicateFile(root, 'ch/one-copy.tex')).toBe('ch/one-copy-2.tex');
    expect(fs.readFileSync(path.join(root, 'ch/one-copy-2.tex'))).toEqual(bytes);
  });
});

describe('deleteFile', () => {
  const remove = async (
    file: string,
    removesLines: boolean,
    trash = async (full: string) => fs.rmSync(full),
  ) => deleteFile(root, file, { seen: (await findFileUses(root, file)).uses, removesLines, trash });

  beforeEach(() => {
    write('main.tex', '\\documentclass{article}\r\n\\input{one}\r\n\\bibliography{a,b}\r\n');
    write('one.tex', '\\input{one}');
    write('a.bib', '');
  });

  it('removes the lines only when asked', async () => {
    const result = await remove('a.bib', true);
    expect(result).toEqual({ file: 'a.bib', changed: ['a.bib', 'main.tex'] });
    expect(read('main.tex')).toContain('\\input{one}\r\n\\bibliography{b}');
    expect((await remove('one.tex', false)).changed).toEqual(['one.tex']);
    expect(read('main.tex')).toContain('\\input{one}');
    expect(exists('one.tex')).toBe(false);
  });

  it('writes the lines back if the recycle bin does not work', async () => {
    const old = read('main.tex');
    const trash = async () => {
      expect(read('main.tex')).not.toContain('\\input{one}');
      throw new Error('no recycle bin');
    };
    await expect(remove('one.tex', true, trash)).rejects.toThrow('nothing was changed');
    expect(read('main.tex')).toBe(old);
  });
});
