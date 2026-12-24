/**
 * The bar at the bottom: what the compiler is doing, how long it took, a downloaded
 * update, and the setting for the auto-compile delay.
 */

import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CompileReport, UpdateState } from '../../shared/api.ts';
import type { Activity } from '../state/useWorkspace.ts';
import { DelaySelect } from './DelaySelect.tsx';
import { Button } from './ui/button.tsx';

interface StatusBarProps {
  activity: Activity;
  report: CompileReport | null;
  unsaved: boolean;
  /** The number of words; null while no document is open. */
  count: ReactNode;
  update: UpdateState;
  onUpdate: () => void;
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
  count,
  update,
  onUpdate,
  compileDelayMs,
  onChangeDelay,
}: StatusBarProps) {
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 px-3 text-xs text-muted-foreground">
      <span role="status" className="flex items-center gap-1.5">
        {activity.phase !== 'idle' && <LoaderCircle className="size-3.5 animate-spin" />}
        {activity.phase === 'compiling' && 'Compiling...'}
        {activity.phase === 'downloading' && `Downloading packages... (${activity.file})`}
        {activity.phase === 'idle' && (report ? describeResult(report) : 'Ready')}
      </span>
      {unsaved && <span>Unsaved changes</span>}
      {count}
      {update.phase === 'ready' && (
        <Button size="sm" className="ml-auto h-5 text-xs" onClick={onUpdate}>
          Restart to update to {update.version}
        </Button>
      )}
      <label className="not-[button+&]:ml-auto flex items-center gap-1.5">
        Compile after
        <DelaySelect value={compileDelayMs} onChange={onChangeDelay} />
      </label>
    </footer>
  );
}
