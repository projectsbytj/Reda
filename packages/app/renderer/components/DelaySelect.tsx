/**
 * The choice of how long Reda waits after the last keystroke before it compiles.
 */

/** Choices for the delay, in milliseconds. */
const DELAYS = [1000, 2000, 3000, 5000, 10_000];

interface DelaySelectProps {
  value: number;
  onChange: (delayMs: number) => void;
  id?: string;
}

/** Draws the list. */
export function DelaySelect({ value, onChange, id }: DelaySelectProps) {
  // A value from a settings file edited by hand must also be in the list.
  const delays = [...new Set([...DELAYS, value])].sort((a, b) => a - b);
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="rounded-xs border border-input bg-background px-1 text-foreground"
    >
      {delays.map((delay) => (
        <option key={delay} value={delay}>
          {delay / 1000} s
        </option>
      ))}
    </select>
  );
}
