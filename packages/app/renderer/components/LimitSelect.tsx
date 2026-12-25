/**
 * The choice of how long a compile may take before Reda stops it.
 */

import { describeLimit } from '@reda/core/browser';

/** Choices for the limit, in minutes. */
const LIMITS = [2, 5, 10, 30].map((minutes) => minutes * 60_000);

interface LimitSelectProps {
  value: number;
  onChange: (limitMs: number) => void;
  id: string;
}

/** Draws the list. */
export function LimitSelect({ value, onChange, id }: LimitSelectProps) {
  // A value from a settings file edited by hand must also be in the list.
  const limits = [...new Set([...LIMITS, value])].sort((a, b) => a - b);
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="rounded-xs border border-input bg-background px-1 text-foreground"
    >
      {limits.map((limit) => (
        <option key={limit} value={limit}>
          {describeLimit(limit)}
        </option>
      ))}
    </select>
  );
}
