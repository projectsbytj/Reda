/**
 * The bar at the bottom: what the compiler is doing, a button to stop it when it takes long, how
 * long it took, a second copy that is old, a downloaded update, and the setting for the auto-compile delay.
 */

import { LoaderCircle, Square } from 'lucide-react';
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
  /** Says that the second copy is old; null while it is not. */
  copyWarning: string | null;
  /** Shows the settings of the second copy. */
  onCopyWarning: () => void;
  update: UpdateState;
  onUpdate: () => void;
  compileDelayMs: number;
  onChangeDelay: (delayMs: number) => void;
  onStop: () => void;
}

/** Describes the last compile in a few words. */
function describeResult(report: CompileReport): string {
  const seconds = (report.durationMs / 1000).toFixed(1);
  const result = report.success
    ? `Compiled in ${seconds} s`
    : `${report.isStopped ? 'Stopped' : 'Failed'} after ${seconds} s`;
  return report.offline ? `${result} (offline)` : result;
}

/** Shows the status. */
export function StatusBar({
  activity,
  report,
  unsaved,
  count,
  copyWarning,
  onCopyWarning,
  update,
  onUpdate,
  compileDelayMs,
  onChangeDelay,
  onStop,
}: StatusBarProps) {
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 px-3 text-xs text-muted-foreground">
      <span role="status" className="flex items-center gap-1.5">
        {activity.phase !== 'idle' && <LoaderCircle className="size-3.5 animate-spin" />}
        {activity.phase === 'compiling' && 'Compiling...'}
        {activity.phase === 'still-compiling' && 'Still compiling'}
        {activity.phase === 'downloading' && `Downloading packages... (${activity.file})`}
        {activity.phase === 'idle' && (report ? describeResult(report) : 'Ready')}
      </span>
      {activity.phase === 'still-compiling' && (
        <Button
          size="sm"
          variant="outline"
          className="-ml-2 h-5 text-xs"
          title="Stop this compile. Your text stays as it is."
          onClick={onStop}
        >
          <Square /> Stop
        </Button>
      )}
      {unsaved && <span>Unsaved changes</span>}
      {count}
      {copyWarning && (
        <button
          type="button"
          title="Show the settings of the second copy"
          className="truncate underline outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onCopyWarning}
        >
          {copyWarning}
        </button>
      )}
      {update.phase === 'ready' && (
        <Button data-update size="sm" className="ml-auto h-5 text-xs" onClick={onUpdate}>
          Restart to update to {update.version}
        </Button>
      )}
      <label className="not-[[data-update]+&]:ml-auto flex items-center gap-1.5">
        Compile after
        <DelaySelect value={compileDelayMs} onChange={onChangeDelay} />
      </label>
    </footer>
  );
}
