import { describe, expect, it } from 'vitest';
import { describePlaces, findText } from './findText.ts';

/** Marks the places that are found. */
function marked(content: string, text: string, matchCase = false, wholeWord = false): string {
  let result = content;
  for (const { from, to } of findText(content, { text, matchCase, wholeWord }).reverse()) {
    result = `${result.slice(0, from)}[${result.slice(from, to)}]${result.slice(to)}`;
  }
  return result;
}

describe('findText', () => {
  it('finds plain text, not a pattern', () => {
    expect(marked('a.c abc (a.c)', 'a.c')).toBe('[a.c] abc ([a.c])');
    expect(marked('$x_1$ \\frac{a}{b}', '\\frac{a}')).toBe('$x_1$ [\\frac{a}]{b}');
    expect(marked('anything', '')).toBe('anything');
  });

  it('matches capitals only when asked', () => {
    expect(marked('Beam BEAM Émile', 'beam')).toBe('[Beam] [BEAM] Émile');
    expect(marked('Beam beam', 'beam', true)).toBe('Beam [beam]');
    expect(marked('Émile', 'émile')).toBe('[Émile]');
  });

  it('finds whole words, also next to letters outside English', () => {
    expect(marked('beam beams crossbeam beam-like', 'beam', false, true)).toBe(
      '[beam] beams crossbeam [beam]-like',
    );
    expect(marked('mät mä', 'mä', false, true)).toBe('mät [mä]');
    expect(marked('\\sigmax \\sigma x\\sigma', '\\sigma', false, true)).toBe(
      '\\sigmax [\\sigma] x[\\sigma]',
    );
  });
});

it('describes the line of each place', () => {
  const content = `One\n  a beam and a beam\n${'x'.repeat(50)}beam${'y'.repeat(300)}`;
  const places = describePlaces(
    content,
    findText(content, { text: 'beam', matchCase: true, wholeWord: false }),
  );
  expect(places.map(({ line, before }) => [line, before])).toEqual([
    [2, 'a '],
    [2, 'a beam and a '],
    [3, `…${'x'.repeat(40)}`],
  ]);
  expect(places[2]!.after).toBe(`${'y'.repeat(160)}…`);
  expect(content.slice(places[1]!.from, places[1]!.to)).toBe('beam');
});
