/**
 * The bar at the bottom: what the compiler is doing, how long it took, and the setting for
 * the auto-compile delay.
 */

import { LoaderCircle } from 'lucide-react';
import type { CompileReport } from '../../shared/api.ts';
import type { Activity } from '../state/useWorkspace.ts';

/** Choices for the delay, in milliseconds. */
const DELAYS = [1000, 2000, 3000, 5000, 10_000];

interface StatusBarProps {
  activity: Activity;
  report: CompileReport | null;
  unsaved: boolean;
  compileDelayMs: number;
  onChangeDelay: (delayMs: number) => void;
}

/** Describes the last compile in a few words. */
function describeResult(report: CompileReport): string {
  const seconds = (report.durationMs / 1000).toFixed(1);
  const result = report.success ? `Compiled in ${seconds} s` : `Failed after ${seconds} s`;
  return report.offline ? `${result} (offline)` : result;
}

/** Shows the status. */
export function StatusBar({
  activity,
  report,
  unsaved,
  compileDelayMs,
  onChangeDelay,
}: StatusBarProps) {
  // A value from a settings file edited by hand must also be in the list.
  const delays = [...new Set([...DELAYS, compileDelayMs])].sort((a, b) => a - b);
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t bg-muted px-3 text-xs text-muted-foreground">
      <span role="status" className="flex items-center gap-1.5">
        {activity.phase !== 'idle' && <LoaderCircle className="size-3.5 animate-spin" />}
        {activity.phase === 'compiling' && 'Compiling...'}
        {activity.phase === 'downloading' && `Downloading packages... (${activity.file})`}
        {activity.phase === 'idle' && (report ? describeResult(report) : 'Ready')}
      </span>
      {unsaved && <span>Unsaved changes</span>}
      <label className="ml-auto flex items-center gap-1.5">
        Compile after
        <select
          value={compileDelayMs}
          onChange={(event) => onChangeDelay(Number(event.target.value))}
          className="rounded-xs border border-input bg-background px-1 text-foreground"
        >
          {delays.map((delay) => (
            <option key={delay} value={delay}>
              {delay / 1000} s
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}
