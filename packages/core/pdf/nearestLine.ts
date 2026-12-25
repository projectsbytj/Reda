/**
 * Finds the line of text that the mouse means when it is beside, above or below the letters.
 */

/** A rectangle; `top` is smaller than `bottom`, as on a screen. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far a value is outside a stretch; 0 inside it. */
const outside = (value: number, from: number, to: number) => Math.max(from - value, value - to, 0);

/** Distance between a point and a box. */
export const distanceTo = ({ left, top, right, bottom }: Box, x: number, y: number) =>
  Math.hypot(outside(x, left, right), outside(y, top, bottom));

/**
 * Returns the number of the line that belongs to a point, or -1 if there are no lines.
 *
 * Beside a line, that line is meant, also when the one above it is longer and therefore nearer.
 * But a page can have two columns: in the empty end of one column, the line in the other column
 * is not meant, although it is at the same height.
 */
export function nearestLine(lines: readonly Box[], x: number, y: number): number {
  /** The first line with the smallest distance, first in one direction and then in the other. */
  const best = (measure: (box: Box) => [number, number] | null) => {
    let found = -1;
    let least: [number, number] = [Infinity, Infinity];
    lines.forEach((box, index) => {
      const size = measure(box);
      if (!size || size[0] > least[0] || (size[0] === least[0] && size[1] >= least[1])) return;
      least = size;
      found = index;
    });
    return found;
  };
  const inColumn = best((box) =>
    outside(x, box.left, box.right) === 0 ? [outside(y, box.top, box.bottom), 0] : null,
  );
  const column = lines[inColumn];
  const beside = best((box) => {
    if (outside(y, box.top, box.bottom) > 0) return null;
    if (column && (box.left >= column.right || column.left >= box.right)) return null;
    return [outside(x, box.left, box.right), 0];
  });
  if (beside >= 0) return beside;
  if (inColumn >= 0) return inColumn;
  return best((box) => [outside(y, box.top, box.bottom), outside(x, box.left, box.right)]);
}
