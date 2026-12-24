/**
 * Tests joining two texts, and the places where only the user can decide.
 */

import { describe, expect, it } from 'vitest';
import { chooseText, mergeTexts } from './mergeTexts.ts';

describe('mergeTexts', () => {
  it('takes over what only one side has changed', () => {
    expect(mergeTexts('a\nb\nc\nd\n', 'A\nb\nc\nd\n', 'a\nb\nc\nD\ne\n')).toEqual([
      'A\nb\nc\nD\ne\n',
    ]);
    expect(mergeTexts('a\nb\nc\n', 'a\nb\nc\n', 'a\nc\n')).toEqual(['a\nc\n']);
    expect(mergeTexts('a\nb\n', 'a\nx\n', 'a\nx\n')).toEqual(['a\nx\n']);
    expect(mergeTexts('', '', 'new\n')).toEqual(['new\n']);
    expect(mergeTexts('', '', '')).toEqual([]);
  });

  it('joins changes of different sentences in one long line', () => {
    const text = (first: string, last: string) => `${first} The load is 5 N. ${last}\n`;
    expect(
      mergeTexts(
        text('It bends.', 'It is stiff.'),
        text('It bends down.', 'It is stiff.'),
        text('It bends.', 'It is very stiff.'),
      ),
    ).toEqual([text('It bends down.', 'It is very stiff.')]);
  });

  it('asks about a sentence that both have changed, and only about that', () => {
    const parts = mergeTexts(
      'Title\n\nFirst. We used steel. Last.\n',
      'Title\n\nFirst. We used iron. Last.\n',
      'New title\n\nFirst. We used wood. Last.\n',
    );
    expect(parts).toEqual([
      'New title\n\nFirst. ',
      { line: 3, base: 'We used steel. ', ours: 'We used iron. ', theirs: 'We used wood. ' },
      'Last.\n',
    ]);
  });

  it('asks when one side has deleted what the other has changed', () => {
    expect(mergeTexts('a\nb\nc\n', 'a\nc\n', 'a\nB\nc\n')).toEqual([
      'a\n',
      { line: 2, base: 'b\n', ours: '', theirs: 'B\n' },
      'c\n',
    ]);
  });

  it('gives back each side exactly when only that side is chosen everywhere', () => {
    // Texts from a few pieces in many orders, with and without a line break at the end.
    let seed = 1;
    const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
    const pieces = ['One. ', 'Two! ', 'e.g. ', '\n', '\n\n', '\\item x\n', '% y', 'a (b.) ', ' '];
    const text = () => Array.from({ length: random(8) }, () => pieces[random(9)]).join('');
    for (let count = 0; count < 3000; count++) {
      const [base, ours] = [text(), text()];
      expect(mergeTexts(base, ours, base).join('')).toBe(ours);
      expect(mergeTexts(base, base, ours).join('')).toBe(ours);
      expect(mergeTexts(base, ours, ours).join('')).toBe(ours);
    }
  });
});

describe('chooseText', () => {
  const passage = (ours: string, theirs: string) => ({ line: 1, base: '', ours, theirs });

  it('keeps one side, or both without joining their words', () => {
    expect(chooseText(passage('a', 'b'), 'ours')).toBe('a');
    expect(chooseText(passage('a', 'b'), 'theirs')).toBe('b');
    expect(chooseText(passage('a\n', 'b\n'), 'both')).toBe('a\nb\n');
    expect(chooseText(passage('One.', 'Two.'), 'both')).toBe('One. Two.');
    expect(chooseText(passage('a', 'b\nc'), 'both')).toBe('a\nb\nc');
    expect(chooseText(passage('', 'b'), 'both')).toBe('b');
  });
});
