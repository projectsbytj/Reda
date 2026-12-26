/** Tests what the interface says about files with program code. */

import { expect, it } from 'vitest';
import type { AddedCode } from '@reda/core/browser';
import { describeAddedCode } from './addedCode.ts';
import { describeLines, readLines } from './visual/listingLines.ts';

const ADDED: AddedCode = {
  path: 'code/a.m',
  isCopy: false,
  isConverted: false,
  isUnreadable: false,
  hasWideCharacters: false,
  lineCount: 40,
};

it('says nothing about a file that just works', () => {
  expect(describeAddedCode('a.m', ADDED)).toEqual([]);
});

it('says which file counts now, and what is special', () => {
  const [copy, saved] = describeAddedCode('A 1.m', { ...ADDED, isCopy: true, isConverted: true });
  expect(copy).toBe(
    'A 1.m was copied to code/a.m. The PDF uses this copy, so edit that one from now on.',
  );
  expect(saved).toContain('saved as UTF-8');
  expect(describeAddedCode('a.m', { ...ADDED, isUnreadable: true })[0]).toContain('are missing');
  expect(describeAddedCode('a.m', { ...ADDED, lineCount: 5000 })[0]).toContain('about 100 pages');
});

it('describes the lines of a card', () => {
  expect(describeLines(null, 40)).toBe('40 lines');
  expect(describeLines(null, 0)).toBe('Empty file');
  expect(describeLines({ first: 3, last: 9 }, 40)).toBe('Lines 3–9 of 40');
  expect(describeLines({ first: 3, last: null }, 40)).toBe('Lines 3–40 of 40');
  expect(describeLines({ first: 40, last: 99 }, 40)).toBe('Line 40 of 40');
  expect(describeLines({ first: 50, last: 60 }, 40)).toBe('No line from 50 on, of 40');
});

it('reads the lines that the user types', () => {
  expect(readLines('3', '9', 40)).toEqual({ first: 3, last: 9 });
  expect(readLines('9', '3', 40)).toEqual({ first: 3, last: 9 });
  expect(readLines('', '', 40)).toBeNull();
  expect(readLines('1', '99', 40)).toBeNull();
  expect(readLines('5', '', 40)).toEqual({ first: 5, last: null });
  expect(readLines('99', '99', 40)).toEqual({ first: 40, last: null });
  expect(readLines('5', '9', null)).toEqual({ first: 5, last: 9 });
  expect(readLines('x', '9', 40)).toBeUndefined();
});
