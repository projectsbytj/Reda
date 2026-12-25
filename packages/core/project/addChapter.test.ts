import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addChapter, planChapter } from './addChapter.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-chapter-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
/** Adds a chapter at the suggested place. */
async function add(openFile: string, title: string) {
  const { places, suggested } = await planChapter(root, openFile);
  return addChapter(root, openFile, title, places[suggested]!);
}

const MAIN =
  '\\documentclass{report}\r\n\\begin{document}\r\n\\include{one}\r\n\\end{document}\r\n';

it('creates the file next to the main document, from any file of it', async () => {
  write('report/main.tex', MAIN);
  write('report/one.tex', '\\chapter{First}');
  expect(await planChapter(root, 'report/one.tex')).toEqual({
    main: 'report/main.tex',
    heading: 'chapter',
    command: 'include',
    places: [
      { at: expect.any(Number), label: 'Before “First” (one)' },
      { at: expect.any(Number), label: 'After “First” (one), at the end' },
    ],
    suggested: 1,
  });
  expect(await add('report/one.tex', 'Résults vs. Theory: 50 %')).toEqual({
    file: 'report/chapters/results-vs-theory-50.tex',
    main: 'report/main.tex',
  });
  expect(read('report/chapters/results-vs-theory-50.tex')).toBe(
    '\\chapter{Résults vs. Theory: 50 \\%}\r\n\r\n',
  );
  expect(read('report/main.tex')).toBe(
    MAIN.replace('{one}\r\n', '{one}\r\n\\include{chapters/results-vs-theory-50}\r\n'),
  );
});

it('never replaces a file, and finds a name for every title', async () => {
  write('main.tex', '\\documentclass{article}\n\\begin{document}\n\\end{document}');
  write('chapters/con-2.tex', 'mine');
  expect((await add('main.tex', '最終章')).file).toBe('chapters/chapter-1.tex');
  expect((await add('main.tex', 'Con')).file).toBe('chapters/chapter-2.tex');
  expect((await add('main.tex', 'Con 2')).file).toBe('chapters/con-2-2.tex');
  expect(read('chapters/con-2.tex')).toBe('mine');
  await expect(add('main.tex', '  ')).rejects.toThrow('Type a title');
});

it('refuses a place that is not there anymore, and a document without a place', async () => {
  write('main.tex', MAIN);
  const { places } = await planChapter(root, 'main.tex');
  write('main.tex', MAIN.replace('\\include{one}', 'Text\\include{one}'));
  await expect(addChapter(root, 'main.tex', 'New', places[0]!)).rejects.toThrow('meantime');
  expect(fs.readdirSync(root)).toEqual(['main.tex']);
  write('main.tex', '\\documentclass{article}\n\\input{all}');
  await expect(planChapter(root, 'main.tex')).rejects.toThrow('no \\begin{document}');
  write('main.tex', '\\documentclass{letter}');
  await expect(planChapter(root, 'main.tex')).rejects.toThrow('no chapters');
});
