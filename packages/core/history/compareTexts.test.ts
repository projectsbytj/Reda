/**
 * Tests the comparison of two texts, word by word.
 */

import { describe, expect, it } from 'vitest';
import { compareTexts } from './compareTexts.ts';

/** Writes the parts of all passages as [-removed-]{+added+}, which is easy to read. */
const marked = (before: string, now: string) =>
  compareTexts(before, now).map(({ parts }) =>
    parts
      .map(({ kind, text }) =>
        kind === 'same' ? text : kind === 'removed' ? `[-${text}-]` : `{+${text}+}`,
      )
      .join(''),
  );

describe('compareTexts', () => {
  it('finds nothing in equal texts', () => {
    expect(compareTexts('Same.\n', 'Same.\n')).toEqual([]);
    expect(compareTexts('', '')).toEqual([]);
  });

  it('marks only the changed words of a long paragraph', () => {
    expect(marked('The beam is stiff and light.\n', 'The beam is very stiff and heavy.\n')).toEqual(
      ['The beam is {+very +}stiff and [-light-]{+heavy+}.\n'],
    );
  });

  it('shows neighbouring replaced words as one replacement', () => {
    expect(marked('We saw one two three here.', 'We saw 1 2 3 here.')).toEqual([
      'We saw [-one two three-]{+1 2 3+} here.',
    ]);
  });

  it('keeps LaTeX commands and words with accents whole', () => {
    expect(marked('\\textbf{ordning}', '\\textit{ordning}')).toEqual([
      '[-\\textbf-]{+\\textit+}{ordning}',
    ]);
    expect(marked('Hållfasthet', 'Hållbarhet')).toEqual(['[-Hållfasthet-]{+Hållbarhet+}']);
  });

  it('makes a passage of each place, with its line', () => {
    const before = 'One.\n\nTwo.\n\nThree.\n';
    const now = 'One!\n\nTwo.\n\nThree.\nFour.\n';
    expect(compareTexts(before, now).map(({ line, newText }) => [line, newText])).toEqual([
      [1, 'One!\n'],
      [6, 'Four.\n'],
    ]);
  });

  it.each([
    ['A.\nB.\nC.\n', 'A.\nC.\n'],
    ['A.\nC.\n', 'A.\nB.\nC.\n'],
    ['A.', 'A.\nB.'],
    ['', 'New.\n'],
    ['Old.\n', ''],
    ['x\ny\nz', 'z\ny\nx'],
  ])('gives places that turn %j back from %j', (before, now) => {
    let text = now;
    // From the end, so that the places of the others stay right.
    for (const { from, to, oldText, newText } of compareTexts(before, now).reverse()) {
      expect(text.slice(from, to)).toBe(newText);
      text = text.slice(0, from) + oldText + text.slice(to);
    }
    expect(text).toBe(before);
  });

  it('stays fast when everything is different', () => {
    const text = (word: string) =>
      Array.from({ length: 8000 }, (_, index) => `${word}${index} ${word}\n`).join('');
    const start = performance.now();
    const passages = compareTexts(text('a'), text('b'));
    expect(passages).toHaveLength(1);
    expect(passages[0]?.parts).toHaveLength(2);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
