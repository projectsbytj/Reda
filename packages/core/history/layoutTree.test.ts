/**
 * Tests where the points and lines of the version tree go.
 */

import { describe, expect, it } from 'vitest';
import { layoutTree } from './layoutTree.ts';

/** Versions written as "id parent parent", the newest first. */
const tree = (...rows: string[]) =>
  rows.map((row) => {
    const [id, ...parents] = row.split(' ');
    return { id: id!, parents };
  });

describe('layoutTree', () => {
  it('draws one line for a history without branches', () => {
    expect(layoutTree(tree('c b', 'b a', 'a'))).toEqual({
      lanes: [0, 0, 0],
      links: [
        { from: 0, to: 1, lane: 0 },
        { from: 1, to: 2, lane: 0 },
      ],
      width: 1,
    });
    expect(layoutTree([])).toEqual({ lanes: [], links: [], width: 0 });
  });

  it('keeps the main line in the first lane, also when another branch is newer', () => {
    const versions = tree('x b', 'c b', 'b a', 'a');
    expect(layoutTree(versions, 'c')).toEqual({
      lanes: [1, 0, 0, 0],
      links: [
        { from: 0, to: 2, lane: 1 },
        { from: 1, to: 2, lane: 0 },
        { from: 2, to: 3, lane: 0 },
      ],
      width: 2,
    });
  });

  it('uses a lane again when its branch has ended', () => {
    const { lanes, width } = layoutTree(tree('y d', 'd c', 'x b', 'c b', 'b a', 'a'), 'd');
    expect(lanes).toEqual([1, 0, 1, 0, 0, 0]);
    expect(width).toBe(2);
  });

  it('draws both lines of a merge, which normal Git can add', () => {
    const { lanes, links } = layoutTree(tree('m b x', 'x a', 'b a', 'a'));
    expect(lanes).toEqual([0, 1, 0, 0]);
    expect(links).toEqual([
      { from: 0, to: 2, lane: 0 },
      { from: 0, to: 1, lane: 1 },
      { from: 1, to: 3, lane: 1 },
      { from: 2, to: 3, lane: 0 },
    ]);
  });

  it('leaves lines open that lead to versions further down', () => {
    expect(layoutTree(tree('c b')).links).toEqual([{ from: 0, to: null, lane: 0 }]);
  });
});
