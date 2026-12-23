/**
 * Tests where pasted images are saved, and that nothing is ever replaced.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveImage } from './saveImage.ts';

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1);
const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
const PDF = new TextEncoder().encode('%PDF-1.7');

let folder: string;
let root: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-image-'));
  root = path.join(folder, 'project');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'main.tex'), '\\documentclass{article}\n\\input{parts/one}\n');
  fs.mkdirSync(path.join(root, 'parts'));
  fs.writeFileSync(path.join(root, 'parts', 'one.tex'), 'Text.');
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('saveImage', () => {
  it('numbers images without a name of their own', async () => {
    expect(await saveImage(root, 'main.tex', 'image.png', PNG)).toBe('figures/figure-1.png');
    expect(await saveImage(root, 'main.tex', '', JPG)).toBe('figures/figure-2.jpg');
    expect(fs.readFileSync(path.join(root, 'figures/figure-1.png'))).toEqual(Buffer.from(PNG));
  });

  it.each([
    ['Beam Test (3).PNG', PNG, 'beam-test-3.png'],
    ['Kräfte_50%.jpeg', JPG, 'krafte-50.jpg'],
    ['drawing.pdf', PDF, 'drawing.pdf'],
    ['wrong-ending.png', JPG, 'wrong-ending.jpg'],
    ['../../outside.png', PNG, 'outside.png'],
    ['aux.png', PNG, 'figure-1.png'],
    ['图.png', PNG, 'figure-1.png'],
  ])('saves %s under a safe name', async (name, bytes, expected) => {
    expect(await saveImage(root, 'main.tex', name, bytes)).toBe(`figures/${expected}`);
    expect(fs.readdirSync(path.join(root, 'figures'))).toEqual([expected]);
  });

  it('never replaces an image, and never uses a name twice', async () => {
    await saveImage(root, 'main.tex', 'beam.png', PNG);
    expect(await saveImage(root, 'main.tex', 'Beam.png', PNG)).toBe('figures/beam-2.png');
    expect(await saveImage(root, 'main.tex', 'beam.jpg', JPG)).toBe('figures/beam-3.jpg');
  });

  it('saves next to the main document when an included file is open', async () => {
    expect(await saveImage(root, 'parts/one.tex', 'a.png', PNG)).toBe('figures/a.png');
    expect(fs.existsSync(path.join(root, 'figures', 'a.png'))).toBe(true);
  });

  it('refuses other files', async () => {
    const gif = new TextEncoder().encode('GIF89a');
    await expect(saveImage(root, 'main.tex', 'a.png', gif)).rejects.toThrow(/PNG, JPG or PDF/);
    expect(fs.existsSync(path.join(root, 'figures'))).toBe(false);
  });

  it('refuses a folder that leads outside the project', async () => {
    const outside = path.join(folder, 'outside');
    fs.mkdirSync(outside);
    // A junction is the kind of link that Windows allows without extra rights.
    fs.symlinkSync(outside, path.join(root, 'figures'), 'junction');
    await expect(saveImage(root, 'main.tex', 'a.png', PNG)).rejects.toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});
