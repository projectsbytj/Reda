/**
 * Tests which list a source goes into, and what happens when doi.org does not help.
 * No test uses the internet.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCitation } from './addCitation.ts';
import type { Fetch } from './lookUpDoi.ts';

let folder: string;
let root: string;

const write = (name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), text);
};
const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');

/** Answers like doi.org. */
const answer = (status: number, facts: unknown = {}): Fetch =>
  vi.fn(async () => ({ ok: status === 200, status, json: async () => facts }));
const paper = (family: string) =>
  answer(200, {
    author: [{ family, given: 'A.' }],
    title: 'T',
    issued: { 'date-parts': [[2020]] },
  });
const never: Fetch = () => {
  throw new Error('This must not use the internet');
};

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-cite-'));
  root = path.join(folder, 'project');
  fs.mkdirSync(root);
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('the list of references', () => {
  it('is created when the document has none', async () => {
    write('main.tex', '\\documentclass{article}\n% \\bibliography{old}\n');
    const fetch = paper('Smith');
    expect(await addCitation(root, 'main.tex', '10.1000/a b#1', fetch)).toEqual({
      key: 'smith2020',
      list: 'references.bib',
      missingIn: 'main.tex',
      bibliography: { name: 'references', style: 'plain' },
    });
    expect(read('references.bib')).toMatch(/^@misc\{smith2020,\n[^@]*\}\n$/);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('https://doi.org/10.1000/a%20b%231');
  });

  it.each([
    ['\\bibliography{lit/sources, other}', 'lit/sources.bib'],
    ['\\addbibresource[location=local]{lit/sources.bib}', 'lit/sources.bib'],
  ])('is the one from %s, also in an included file', async (command, list) => {
    write('doc/main.tex', '\\documentclass{article}\n\\input{end}\n\\input{one}\n');
    write('doc/end.tex', command);
    write('doc/one.tex', 'Text.');
    const result = await addCitation(root, 'doc/one.tex', '10.1000/a', paper('Smith'));
    expect(result).toEqual({
      key: 'smith2020',
      list: `doc/${list}`,
      missingIn: null,
      bibliography: null,
    });
    expect(read(`doc/${list}`)).toContain('@misc{smith2020,');
  });

  it('keeps what is in it, with its line endings', async () => {
    write('main.tex', '\\documentclass{article}\n\\bibliography{refs}\n');
    const old = '\uFEFF% mine\r\n@book{smith2020,\r\n  title={X}}';
    write('refs.bib', old);
    expect((await addCitation(root, 'main.tex', '10.1000/a', paper('Smith'))).key).toBe(
      'smith2020a',
    );
    const text = read('refs.bib');
    expect(text.startsWith(`${old}\r\n\r\n@misc{smith2020a,\r\n`)).toBe(true);
    expect(text.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it.each(['doi = {10.1000/A_b}', 'DOI="https://doi.org/10.1000/a\\_b"'])(
    'is not changed when it has the source: %s',
    async (field) => {
      write('main.tex', '\\documentclass{article}\n\\bibliography{refs}\n');
      const list = `@book{other, doi={10.1/x}}\n@article{mine, title={T},\n ${field}}\n`;
      write('refs.bib', list);
      expect((await addCitation(root, 'main.tex', '10.1000/a_b', never)).key).toBe('mine');
      expect(read('refs.bib')).toBe(list);
    },
  );

  it.each([
    ['\\usepackage{natbib}', 'plainnat'],
    ['\\bibliographystyle{ieeetr}', null],
  ])('gets a style that fits %s', async (code, style) => {
    write('main.tex', `\\documentclass{article}\n${code}\n`);
    const result = await addCitation(root, 'main.tex', '10.1000/a', paper('Smith'));
    expect(result.bibliography?.style).toBe(style);
  });

  it.each([
    ['\\begin{thebibliography}{9}', /by hand/],
    ['\\usepackage[style=ieee]{biblatex}', /addbibresource/],
    ['\\bibliography{../../outside}', /outside the project/],
  ])('is not guessed for %s', async (code, message) => {
    write('main.tex', `\\documentclass{article}\n${code}\n`);
    await expect(addCitation(root, 'main.tex', '10.1000/a', never)).rejects.toThrow(message);
    expect(fs.readdirSync(root)).toEqual(['main.tex']);
  });
});

describe('problems with doi.org', () => {
  it.each([
    ['an unknown DOI', answer(404), /does not know 10\.1000\/a/],
    ['too many requests', answer(429), /busy/],
    ['a page instead of facts', answer(200, 'text'), /no details/],
    [
      'no internet',
      (async () => {
        throw new TypeError('failed');
      }) as Fetch,
      /internet connection/,
    ],
  ])('%s', async (_name, fetch, message) => {
    write('main.tex', '\\documentclass{article}\n');
    await expect(addCitation(root, 'main.tex', '10.1000/a', fetch)).rejects.toThrow(message);
    expect(fs.readdirSync(root)).toEqual(['main.tex']);
  });
});
