/**
 * The tree of all saved versions, the newest at the top. Every version is a point that can be
 * clicked. Lines lead from each version to the one it was made from, and labels show where the
 * branches end and where the user is now.
 */

import { cn } from 'cn';
import { Bookmark, GitBranch, MapPin } from 'lucide-react';
import { useMemo } from 'react';
import { layoutTree, type Branch, type Version, type VersionList } from '@reda/core/browser';

interface VersionTreeProps {
  list: VersionList;
  /** Id of the selected version. */
  selected: string | null;
  onSelect: (version: Version) => void;
}

/** Height of a version and of the name of a day; the lines need to know it. */
const ROW = 28;
/** Distance between two lanes, and the widest that all lanes may be together. */
const LANE = 16;
const MAX_WIDTH = 128;
const COLORS = [
  'var(--primary)',
  'var(--code-argument)',
  'var(--warning)',
  'var(--destructive)',
  'var(--code-comment)',
];

/** The day of a moment in words, for headings. */
export function dayOf(time: number): string {
  const day = new Date(time);
  const daysAgo = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toDateString() === day.toDateString();
  };
  if (daysAgo(0)) return 'Today';
  if (daysAgo(1)) return 'Yesterday';
  return day.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The time of day, written as on the rest of the computer. */
export const timeOf = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Puts versions that follow each other on the same day together. */
function byDay(versions: Version[]): { day: string; versions: Version[] }[] {
  const days: { day: string; versions: Version[] }[] = [];
  for (const version of versions) {
    const day = dayOf(version.time);
    const last = days.at(-1);
    if (last?.day === day) last.versions.push(version);
    else days.push({ day, versions: [version] });
  }
  return days;
}

const colorOf = (lane: number) => COLORS[lane % COLORS.length];

/** The name of a branch at the version where it ends. */
function BranchLabel({ branch, isCurrent }: { branch: Branch; isCurrent: boolean }) {
  const Icon = isCurrent ? MapPin : GitBranch;
  return (
    <span
      title={isCurrent ? `You are here, on the branch ${branch.name}` : `Branch ${branch.name}`}
      className={cn(
        'flex max-w-32 min-w-0 shrink-0 items-center gap-1 border px-1 text-xs',
        isCurrent
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-input bg-background text-foreground',
      )}
    >
      <Icon className="size-3 shrink-0" />
      <span className="truncate">{branch.name}</span>
      {isCurrent && <span className="sr-only">(you are here)</span>}
    </span>
  );
}

/** Draws the tree. */
export function VersionTree({ list, selected, onSelect }: VersionTreeProps) {
  const { versions, branches, current } = list;
  const main = branches[0]?.newest;
  const { lanes, links, width } = useMemo(() => layoutTree(versions, main), [versions, main]);
  const days = byDay(versions);

  /** The middle of each version, counted from the top of the list. */
  const heights: number[] = [];
  let bottom = 0;
  for (const day of days) {
    bottom += ROW;
    for (let index = 0; index < day.versions.length; index++) {
      heights.push(bottom + ROW / 2);
      bottom += ROW;
    }
  }
  const gap = Math.min(LANE, MAX_WIDTH / width);
  const x = (lane: number) => (lane + 0.5) * gap;
  const treeWidth = width * gap;

  /** A line that leaves its lane only next to the points, so that it passes the others. */
  const pathOf = ({ from, to, lane }: (typeof links)[number]) => {
    const [startX, laneX, startY] = [x(lanes[from]!), x(lane), heights[from]!];
    const start =
      startX === laneX
        ? `M${startX} ${startY}`
        : `M${startX} ${startY}C${startX} ${startY + ROW / 2} ${laneX} ${startY + ROW / 2} ${laneX} ${startY + ROW}`;
    if (to === null) return `${start}V${bottom}`;
    const [endX, endY] = [x(lanes[to]!), heights[to]!];
    if (endX === laneX) return `${start}V${endY}`;
    return `${start}V${endY - ROW}C${laneX} ${endY - ROW / 2} ${endX} ${endY - ROW / 2} ${endX} ${endY}`;
  };

  return (
    <div className="relative">
      <svg
        aria-hidden
        width={treeWidth}
        height={bottom}
        className="pointer-events-none absolute top-0 left-1 z-10"
      >
        {links.map((link) => (
          <path
            key={`${link.from}-${link.lane}`}
            d={pathOf(link)}
            fill="none"
            stroke={colorOf(link.lane)}
            strokeWidth={2}
          />
        ))}
        {versions.map(({ id, kind }, row) => (
          <circle
            key={id}
            cx={x(lanes[row]!)}
            cy={heights[row]}
            r={id === selected ? 6 : kind === 'named' ? 5 : 4}
            // The selected point is a ring, so that it does not depend on a color.
            fill={id === selected ? 'var(--background)' : colorOf(lanes[row]!)}
            stroke={colorOf(lanes[row]!)}
            strokeWidth={id === selected ? 3 : 0}
          />
        ))}
      </svg>
      {days.map(({ day, versions }) => (
        <section key={versions[0]!.id} aria-label={day}>
          <h3
            style={{ height: ROW, paddingLeft: treeWidth + 12 }}
            className="flex items-center text-xs text-muted-foreground"
          >
            {day}
          </h3>
          <ul>
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  aria-current={version.id === selected}
                  title={version.name}
                  onClick={() => onSelect(version)}
                  style={{ height: ROW, paddingLeft: treeWidth + 12 }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md pr-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                    version.id === selected && 'bg-accent',
                  )}
                >
                  <span className="shrink-0 text-muted-foreground">{timeOf(version.time)}</span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate',
                      version.kind === 'named' && 'font-semibold',
                    )}
                  >
                    {version.name}
                  </span>
                  {version.kind === 'named' && (
                    <Bookmark className="size-3.5 shrink-0 text-primary" />
                  )}
                  {branches
                    .filter(({ newest }) => newest === version.id)
                    .map((branch) => (
                      <BranchLabel
                        key={branch.id}
                        branch={branch}
                        isCurrent={branch.id === current?.id}
                      />
                    ))}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
