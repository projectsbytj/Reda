/**
 * Tests for the "Did you mean" search and the text for the "Copy for Claude" button.
 */

import { describe, expect, it } from 'vitest';
import { closestWord, editDistance } from './closestWord.ts';
import { formatForClaude } from './copyForClaude.ts';
import { RULES } from './rules.ts';
import { COMMANDS, ENVIRONMENTS } from './vocabulary.ts';

describe('editDistance', () => {
  it.each([
    ['begin', 'begin', 0],
    ['begn', 'begin', 1],
    ['bgein', 'begin', 1], // two swapped letters are one mistake
    ['emphh', 'emph', 1],
    ['', 'abc', 3],
  ])('%s -> %s = %i', (a, b, distance) => {
    expect(editDistance(a, b)).toBe(distance);
  });
});

describe('closestWord', () => {
  it.each([
    ['begn', 'begin'],
    ['setcion', 'section'],
    ['textbff', 'textbf'],
    ['aplha', 'alpha'],
    ['fraq', 'frac'],
  ])('suggests for %s', (typed, expected) => {
    expect(closestWord(typed, COMMANDS)).toBe(expected);
  });

  it('suggests nothing when no word is close', () => {
    expect(closestWord('myowncommand', COMMANDS)).toBeNull();
    expect(closestWord('zz', ENVIRONMENTS)).toBeNull();
  });
});

describe('RULES', () => {
  it('gives every rule its own id', () => {
    const ids = RULES.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('formatForClaude', () => {
  it('contains the log, the place and the lines around it', () => {
    const text = formatForClaude(
      { file: '/home/me/a.tex', line: 2, severity: 'error', raw: '! Odd.', title: 'Odd' },
      'a.tex',
      'one\ntwo\nthree',
    );
    expect(text).toContain('a.tex, line 2');
    expect(text).toContain('! Odd.');
    expect(text).toContain('  1: one\n> 2: two\n  3: three');
    // The full path can contain the user's name and does not help anyone.
    expect(text).not.toContain('/home/me');
  });
});
