import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeDocument } from './describeDocument.ts';

let root: string;
beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda-describe-')));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), text);
};

it('collects the files, the numbers and the sources of a document', async () => {
  const main =
    '\\documentclass{article}\n\\begin{document}\n\\input{parts/a}\\bibliography{refs, ../../outside}\n\\end{document}';
  write('paper/main.tex', main);
  write('paper/parts/a.tex', '\\section{A}\\label{sec:a}');
  write('paper/refs.bib', '@book{k, title={T}, year=2020}');
  write('paper/.build/main.aux', '\\newlabel{sec:a}{{1}{1}}\n\\@input{b.aux}\n\\bibcite{k}{1}');
  write('paper/.build/b.aux', '\\newlabel{sec:b}{{2}{1}}');
  expect(await describeDocument(root, 'paper/parts/a.tex')).toEqual({
    rootFile: 'paper/main.tex',
    sources: [
      { file: 'paper/main.tex', text: main },
      { file: 'paper/parts/a.tex', text: '\\section{A}\\label{sec:a}' },
    ],
    labels: { 'sec:a': '1', 'sec:b': '2' },
    citations: { k: '1' },
    bibliography: [{ key: 'k', author: '', title: 'T', year: '2020' }],
  });
});

it('works before the first compile', async () => {
  write('main.tex', '\\documentclass{article}');
  expect(await describeDocument(root, 'main.tex')).toMatchObject({ labels: {}, citations: {} });
});

it('gives the packages and the class that are files of the project', async () => {
  write(
    'main.tex',
    '\\documentclass{thesis}\\usepackage{siunitx, style/units}\\usepackage{../far}',
  );
  write('thesis.cls', '% class');
  write('style/units.sty', '\\sisetup{per-mode=symbol}');
  const { sources, styles } = await describeDocument(root, 'main.tex');
  expect(sources.map(({ file }) => file)).toEqual(['main.tex']);
  expect(styles).toEqual([
    { file: 'thesis.cls', text: '% class' },
    { file: 'style/units.sty', text: '\\sisetup{per-mode=symbol}' },
  ]);
});
