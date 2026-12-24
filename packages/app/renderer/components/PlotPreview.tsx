/** A quick drawing of a plot, to see that the right columns are chosen. */

import type { DataColumn, PlotOptions } from '@reda/core/browser';

const WIDTH = 480;
const HEIGHT = 260;
const LEFT = 62;
const BOTTOM = 46;
const TOP = 10;
const RIGHT = 12;
/** More would make the window slow, and nobody could see them. */
const MAX_POINTS = 1500;
const COLORS = [
  'var(--code-command)',
  'var(--code-argument)',
  'var(--code-math)',
  'var(--primary)',
];

/** Returns round numbers for an axis. */
function ticks(min: number, max: number): number[] {
  const rough = (max - min) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5].find((factor) => factor * power >= rough) ?? 10);
  const found: number[] = [];
  for (let index = Math.ceil(min / step); index * step <= max + step * 1e-6; index++) {
    found.push(Number((index * step).toPrecision(6)));
  }
  return found;
}

/** Returns the smallest and the largest value, never the same one twice. */
function rangeOf(columns: readonly DataColumn[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const { values } of columns) {
    for (const value of values) {
      if (value === null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  return min === max ? [min - 1, max + 1] : [min, max];
}

interface PlotPreviewProps {
  x: DataColumn;
  ys: readonly DataColumn[];
  options: Pick<PlotOptions, 'xLabel' | 'yLabel' | 'style'>;
}

/** Draws the preview. */
export function PlotPreview({ x, ys, options }: PlotPreviewProps) {
  const [xMin, xMax] = rangeOf([x]);
  const [yMin, yMax] = rangeOf(ys);
  const toX = (value: number) => LEFT + ((value - xMin) / (xMax - xMin)) * (WIDTH - LEFT - RIGHT);
  const toY = (value: number) =>
    HEIGHT - BOTTOM - ((value - yMin) / (yMax - yMin)) * (HEIGHT - BOTTOM - TOP);
  const every = Math.ceil(x.values.length / MAX_POINTS);

  return (
    <svg
      role="img"
      aria-label="Preview of the plot"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="w-full border bg-muted/40 text-muted-foreground"
      fontSize="11"
      fill="currentColor"
    >
      {ticks(xMin, xMax).map((tick) => (
        <g key={`x${tick}`}>
          <path d={`M${toX(tick)} ${TOP}V${HEIGHT - BOTTOM}`} stroke="var(--border)" />
          <text x={toX(tick)} y={HEIGHT - BOTTOM + 14} textAnchor="middle">
            {tick}
          </text>
        </g>
      ))}
      {ticks(yMin, yMax).map((tick) => (
        <g key={`y${tick}`}>
          <path d={`M${LEFT} ${toY(tick)}H${WIDTH - RIGHT}`} stroke="var(--border)" />
          <text x={LEFT - 6} y={toY(tick) + 4} textAnchor="end">
            {tick}
          </text>
        </g>
      ))}
      {ys.map(({ index, values }, number) => {
        // A missing number leaves a gap in the line.
        const points = values.flatMap((y, row) => {
          const at = x.values[row] ?? null;
          if (row % every !== 0) return [];
          return [y === null || at === null ? null : ([toX(at), toY(y)] as const)];
        });
        const line = points
          .map((point, at) => point && `${points[at - 1] ? 'L' : 'M'}${point[0]} ${point[1]}`)
          .join('');
        const color = COLORS[number % COLORS.length];
        return (
          <g key={index}>
            {options.style !== 'points' && (
              <path d={line} fill="none" stroke={color} strokeWidth="1.5" />
            )}
            {options.style !== 'line' &&
              points.map(
                (point, at) =>
                  point && <circle key={at} cx={point[0]} cy={point[1]} r="2" fill={color} />,
              )}
          </g>
        );
      })}
      <text x={(LEFT + WIDTH) / 2} y={HEIGHT - 10} textAnchor="middle" fontSize="12">
        {options.xLabel}
      </text>
      <text
        transform={`translate(14 ${(HEIGHT - BOTTOM) / 2}) rotate(-90)`}
        textAnchor="middle"
        fontSize="12"
      >
        {options.yLabel}
      </text>
    </svg>
  );
}
