import { expect, it } from 'vitest';
import { nearestLine, type Box } from './nearestLine.ts';

const box = (left: number, top: number, right: number): Box => ({
  left,
  top,
  right,
  bottom: top + 10,
});

/** Two columns: the first has a long and a short line, the second goes further down. */
const LINES = [
  box(0, 0, 100),
  box(0, 12, 30),
  box(120, 0, 220),
  box(120, 12, 220),
  box(120, 80, 220),
];

it.each([
  ['on a line', 50, 5, 0],
  ['between two lines', 10, 10.8, 0],
  ['beside a short line, below a long one', 90, 17, 1],
  ['at the left of a line', -20, 17, 1],
  ['at the right of the page', 300, 17, 3],
  ['in the empty end of the first column', 20, 85, 1],
  ['below everything', 150, 300, 4],
  ['above everything, in the margin', -20, -50, 0],
])('finds the line %s', (_name, x, y, line) => {
  expect(nearestLine(LINES, x, y)).toBe(line);
});

it('finds nothing on an empty page', () => {
  expect(nearestLine([], 1, 1)).toBe(-1);
});
