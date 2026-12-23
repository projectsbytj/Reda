/**
 * Tests that images are found where LaTeX finds them, and never outside the project.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readImage } from './readImage.ts';

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1);
const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
const PDF = new TextEncoder().encode('%PDF-1.7');

let folder: string;
let root: string;

/** Writes a file; the path starts at the temporary folder that contains the project. */
function write(name: string, contents: string | Uint8Array): void {
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-image-'));
  root = path.join(folder, 'project');
  write('project/main.tex', '\\documentclass{article}\n\\input{parts/one}\n');
  write('project/parts/one.tex', 'Text.');
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('readImage', () => {
  it('reads PNG, JPG and PDF files, whatever their ending', async () => {
    for (const [type, bytes] of Object.entries({ png: PNG, jpg: JPG, pdf: PDF })) {
      write('project/figures/a b.png', bytes);
      expect(await readImage(root, 'main.tex', 'figures/a b.png')).toEqual({
        status: 'found',
        file: 'figures/a b.png',
        type,
        bytes: new Uint8Array(bytes),
      });
    }
  });

  it('starts at the main document when an included file is open', async () => {
    write('project/a.png', PNG);
    expect(await readImage(root, 'parts/one.tex', 'a.png')).toMatchObject({ file: 'a.png' });
  });

  it('adds the ending in the order of Tectonic', async () => {
    write('project/a.jpg', JPG);
    expect(await readImage(root, 'main.tex', 'a')).toMatchObject({ file: 'a.jpg' });
    write('project/a.png', PNG);
    expect(await readImage(root, 'main.tex', 'a')).toMatchObject({ file: 'a.png' });
    write('project/a.pdf', PDF);
    expect(await readImage(root, 'main.tex', 'a')).toMatchObject({ file: 'a.pdf' });
    // A dot in the name is not always the start of an ending.
    write('project/beam.v2.png', PNG);
    expect(await readImage(root, 'main.tex', 'beam.v2')).toMatchObject({ file: 'beam.v2.png' });
  });

  it('looks in the folders of \\graphicspath after the folder of the document', async () => {
    write(
      'project/main.tex',
      '\\documentclass{article}\n% \\graphicspath{{no/}}\n\\graphicspath{ {one/} {two/} }\n',
    );
    write('project/no/a.png', PNG);
    expect(await readImage(root, 'main.tex', 'a.png')).toEqual({ status: 'missing' });
    write('project/two/a.png', PNG);
    expect(await readImage(root, 'main.tex', 'a.png')).toMatchObject({ file: 'two/a.png' });
    write('project/one/a.png', PNG);
    expect(await readImage(root, 'main.tex', 'a.png')).toMatchObject({ file: 'one/a.png' });
    write('project/a.png', PNG);
    expect(await readImage(root, 'main.tex', 'a.png')).toMatchObject({ file: 'a.png' });
  });

  it('tells when there is no image, or one that LaTeX cannot read', async () => {
    expect(await readImage(root, 'main.tex', 'a.png')).toEqual({ status: 'missing' });
    fs.mkdirSync(path.join(root, 'a.png'));
    expect(await readImage(root, 'main.tex', 'a.png')).toEqual({ status: 'missing' });
    write('project/b.png', 'GIF89a');
    expect(await readImage(root, 'main.tex', 'b.png')).toEqual({ status: 'unsupported' });
    // Other files of the project are not sent either.
    expect(await readImage(root, 'main.tex', 'main.tex')).toEqual({ status: 'unsupported' });
  });

  it('refuses paths outside the project, also when there is an image', async () => {
    write('secret.png', PNG);
    for (const name of [
      '../secret.png',
      '../nothing.png',
      'figures/../../secret',
      path.join(folder, 'secret.png'),
      '//server/share/a.png',
    ]) {
      expect(await readImage(root, 'main.tex', name)).toEqual({ status: 'outside' });
    }
    write('project/main.tex', '\\documentclass{article}\\graphicspath{{../}}');
    expect(await readImage(root, 'main.tex', 'secret.png')).toEqual({ status: 'outside' });
  });

  it('refuses links that lead outside', async () => {
    write('outside/a.png', PNG);
    // A junction is the kind of link that Windows allows without extra rights.
    fs.symlinkSync(path.join(folder, 'outside'), path.join(root, 'figures'), 'junction');
    expect(await readImage(root, 'main.tex', 'figures/a.png')).toEqual({ status: 'outside' });
  });

  it('refuses a document outside the project', async () => {
    write('other.tex', '');
    write('project/a.png', PNG);
    await expect(readImage(root, '../other.tex', 'a.png')).rejects.toThrow(/outside/);
  });
});
