/**
 * Tests when second copies are made, and what the user is told about them.
 */

import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listCopies } from './restoreCopy.ts';
import { SecondCopies } from './secondCopies.ts';

let folder: string;
let root: string;
let place: string;
let copies: SecondCopies;

const start = () => {
  const made = new SecondCopies(path.join(folder, 'settings/second-copies.json'), {
    settleMs: 5,
    retryMs: 50,
  });
  made.setOpen(root);
  return made;
};
const text = async () => {
  const [found] = await listCopies(place).catch(() => []);
  if (!found) return null;
  const file = path.join(found.folder, 'project/main.tex');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};
const errorWith = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda copies ')));
  root = path.join(folder, 'project');
  place = path.join(folder, 'usb');
  fs.mkdirSync(root);
  fs.mkdirSync(place);
  fs.writeFileSync(path.join(root, 'main.tex'), 'One.');
  copies = start();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await copies.finish(0);
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('second copies', () => {
  it('do nothing until the user chooses a folder', async () => {
    copies.request(root);
    await copies.setOn(true);
    expect(await copies.state()).toMatchObject({ isOn: false, folder: null, lastCopy: null });
    expect(fs.existsSync(path.join(root, '.reda'))).toBe(false);
  });

  it('start at once and are remembered', async () => {
    await copies.choose(place);
    await vi.waitFor(async () => expect((await copies.state()).lastCopy).not.toBeNull());
    expect(await copies.state()).toMatchObject({ isOn: true, folder: place, isSameDisk: true });
    await copies.finish(1000);
    const { lastCopy } = await copies.state();

    fs.renameSync(place, `${place} away`);
    copies = start();
    copies.request(root);
    // The drive is missing, and Reda still knows when the last copy was.
    await vi.waitFor(async () =>
      expect(await copies.state()).toMatchObject({ isWaiting: true, lastCopy }),
    );
    expect((await copies.state()).problem).toMatch(/not there now/);
    fs.writeFileSync(path.join(root, 'main.tex'), 'Two.');
    fs.renameSync(`${place} away`, place);
    await vi.waitFor(async () => expect(await text()).toBe('Two.'));
    await vi.waitFor(async () => expect((await copies.state()).problem).toBeNull());
    expect(fs.readdirSync(place)).toHaveLength(2);
  });

  it('do not write to another drive in the same place', async () => {
    await copies.choose(place);
    await vi.waitFor(async () => expect(await text()).toBe('One.'));
    await vi.waitFor(async () => expect((await copies.state()).isCopying).toBe(false));
    fs.renameSync(place, `${place} away`);
    fs.mkdirSync(place);
    copies.request(root);
    await vi.waitFor(async () =>
      expect((await copies.state()).problem).toMatch(/Another drive seems/),
    );
    expect(fs.readdirSync(place)).toEqual([]);
    // The user says that it is right.
    await copies.choose(place);
    await vi.waitFor(async () => expect(await text()).toBe('One.'));
  });

  it('explain a full drive and one without permission', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await copies.choose(place);
    await vi.waitFor(async () => expect((await copies.state()).lastCopy).not.toBeNull());
    for (const [code, message] of [
      ['ENOSPC', /no room left/],
      ['EACCES', /may not write/],
    ] as const) {
      const open = fsPromises.open.bind(fsPromises);
      vi.spyOn(fsPromises, 'open').mockImplementation(async (file, ...rest) => {
        if (String(file).startsWith(place) && rest[0] === 'wx') throw errorWith(code);
        return open(file, ...rest);
      });
      fs.writeFileSync(path.join(root, 'main.tex'), `${code}.`);
      copies.request(root);
      await vi.waitFor(async () => expect((await copies.state()).problem).toMatch(message));
      vi.mocked(fsPromises.open).mockRestore();
      await vi.waitFor(async () => expect((await copies.state()).problem).toBeNull());
      expect(await text()).toBe(`${code}.`);
    }
  });

  it('refuse a folder in the project, and explain a project in the folder', async () => {
    fs.mkdirSync(path.join(root, 'copies'));
    await expect(copies.choose(path.join(root, 'copies'))).rejects.toThrow(/inside this project/);
    await expect(copies.choose(folder)).rejects.toThrow(/This project is inside/);
    expect((await copies.state()).isOn).toBe(false);
    await copies.choose(place);
    const inside = path.join(place, 'other');
    fs.mkdirSync(inside);
    fs.writeFileSync(path.join(inside, 'main.tex'), 'x');
    copies.setOpen(inside);
    copies.request(inside);
    await vi.waitFor(async () =>
      expect((await copies.state()).problem).toMatch(/This project is inside/),
    );
  });

  it('finish the last copy while closing, but not forever', async () => {
    await copies.choose(place);
    await copies.finish(5000);
    expect(await text()).toBe('One.');

    copies = start();
    fs.writeFileSync(path.join(root, 'main.tex'), 'Two.');
    const open = fsPromises.open.bind(fsPromises);
    // A network drive that does not answer.
    vi.spyOn(fsPromises, 'open').mockImplementation((file, ...rest) =>
      String(file).startsWith(place) ? new Promise(() => {}) : open(file, ...rest),
    );
    copies.request(root);
    const before = Date.now();
    await copies.finish(100);
    expect(Date.now() - before).toBeLessThan(2000);
    vi.restoreAllMocks();
    expect(await text()).toBe('One.');
  });

  it('keep the copies when they are turned off', async () => {
    await copies.choose(place);
    await vi.waitFor(async () => expect(await text()).toBe('One.'));
    await copies.setOn(false);
    fs.writeFileSync(path.join(root, 'main.tex'), 'Two.');
    copies.request(root);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await text()).toBe('One.');
    await copies.setOn(true);
    await vi.waitFor(async () => expect(await text()).toBe('Two.'));
  });
});
