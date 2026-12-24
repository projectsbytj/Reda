/**
 * Decides where the points and lines of the version tree go.
 *
 * Every version is a point in a row of its own, the newest at the top. Lines run in lanes, which
 * are columns next to each other. A branch keeps its lane until it reaches the version that it
 * started from.
 */

/** A line from a version down to the one it was made from. */
export interface TreeLink {
  /** Row of the newer version. */
  from: number;
  /** Row of the older version; null if it is further down than the list goes. */
  to: number | null;
  /** The lane between the two rows. */
  lane: number;
}

/** The places of a complete tree. */
export interface TreeLayout {
  /** The lane of the point in each row. */
  lanes: number[];
  links: TreeLink[];
  /** Number of lanes. */
  width: number;
}

/**
 * Lays out versions.
 *
 * @param versions Each one before those it was made from.
 * @param main Id of the version whose line is always in the first lane, so that the tree keeps its
 *   shape when the user goes to another branch.
 */
export function layoutTree(
  versions: readonly { id: string; parents: readonly string[] }[],
  main?: string,
): TreeLayout {
  const lanes: number[] = [];
  const links: TreeLink[] = [];
  /** The version that each lane leads to, with its lines so far; undefined for a free lane. */
  const open: ({ id: string; links: TreeLink[] } | undefined)[] = [];
  if (main !== undefined) open.push({ id: main, links: [] });
  let width = 0;

  const freeLane = () => {
    const free = open.findIndex((entry) => entry === undefined);
    return free === -1 ? open.length : free;
  };

  for (const [row, { id, parents }] of versions.entries()) {
    const known = open.findIndex((entry) => entry?.id === id);
    const lane = known === -1 ? freeLane() : known;
    lanes.push(lane);
    width = Math.max(width, lane + 1);
    // Several branches can end here, because they all started from this version.
    for (const [index, entry] of open.entries()) {
      if (entry?.id !== id) continue;
      for (const link of entry.links) link.to = row;
      open[index] = undefined;
    }
    for (const [index, parent] of parents.entries()) {
      const shared = index === 0 ? -1 : open.findIndex((entry) => entry?.id === parent);
      const place = index === 0 ? lane : shared === -1 ? freeLane() : shared;
      const link: TreeLink = { from: row, to: null, lane: place };
      links.push(link);
      if (shared === -1) open[place] = { id: parent, links: [link] };
      else open[place]!.links.push(link);
      width = Math.max(width, place + 1);
    }
  }
  return { lanes, links, width };
}
