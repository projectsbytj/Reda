/**
 * Makes a row of buttons fit in one line: a row that is too wide goes to the next, shorter
 * version of itself, and back again when there is room.
 *
 * The row itself is measured, because the width of a text depends on the system and its fonts.
 */

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The width that the row needs, also if it is wider than its place. */
function neededWidth(row: HTMLElement): number {
  const style = getComputedStyle(row);
  // An open menu is a child of the row, but it lies above the page.
  const parts = [...row.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.popover === null && child.getClientRects().length > 0,
  );
  const widths = parts.map(
    (part) => part.offsetWidth + parseFloat(getComputedStyle(part).marginRight),
  );
  return (
    widths.reduce((sum, width) => sum + width, 0) +
    parseFloat(style.columnGap || '0') * (parts.length - 1) +
    parseFloat(style.paddingLeft) +
    parseFloat(style.paddingRight)
  );
}

/** What the search found so far. */
interface Found {
  /** The contents that it is about. */
  contents: string;
  /** The width that each longer version needed. None of them fits. */
  needed: number[];
}

/**
 * Finds the first version of the row that fits.
 *
 * @param levels How many shorter versions there are.
 * @param contents Something that changes when the row gets other buttons or texts.
 * @returns The version to draw: 0 is the complete row, and `levels` the shortest one.
 */
export function useFittingLevel(
  levels: number,
  contents: string,
): [row: RefObject<HTMLDivElement | null>, level: number] {
  const row = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<Found>({ contents, needed: [] });
  // Other buttons need another width, so the search starts again.
  const level = found.contents === contents ? found.needed.length : 0;

  const fit = useCallback(() => {
    const element = row.current;
    if (!element || element.clientWidth === 0) return;
    const width = neededWidth(element);
    const place = element.clientWidth;
    setFound((before) => {
      const needed = before.contents === contents ? before.needed : [];
      // The measured row is the version of the last drawing, and not of a change in between.
      if (needed.length !== level) return before;
      if (width > place && level < levels) return { contents, needed: [...needed, width] };
      const longer = needed.at(-1);
      if (longer !== undefined && longer <= place) return { contents, needed: needed.slice(0, -1) };
      return before;
    });
  }, [contents, level, levels]);

  // Before the page is painted, so nobody sees the versions in between.
  useLayoutEffect(() => {
    fit();
    const observer = new ResizeObserver(fit);
    if (row.current) observer.observe(row.current);
    return () => observer.disconnect();
  }, [fit]);
  return [row, level];
}
