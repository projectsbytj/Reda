/**
 * The part of the settings about new versions of Reda.
 */

import { useEffect, useState } from 'react';
import type { UpdateState } from '../../shared/api.ts';
import { Button } from './ui/button.tsx';

interface UpdateSettingsProps {
  state: UpdateState;
  automatic: boolean;
  onChangeAutomatic: (automatic: boolean) => void;
  onError: (error: unknown) => void;
}

/** Describes the state in one sentence. */
function describe(state: UpdateState): string {
  switch (state.phase) {
    case 'unavailable':
      return 'This copy was not installed, so it cannot update itself.';
    case 'idle':
      return '';
    case 'checking':
      return 'Looking for a new version...';
    case 'latest':
      return 'This is the newest version.';
    case 'downloading':
      return `Downloading Reda ${state.version}...`;
    case 'ready':
      return `Reda ${state.version} is ready to install.`;
    case 'failed':
      return 'Could not get an update. Check your internet connection and try again.';
  }
}

/** Shows the version and the choices. */
export function UpdateSettings({
  state,
  automatic,
  onChangeAutomatic,
  onError,
}: UpdateSettingsProps) {
  const [version, setVersion] = useState('');
  useEffect(() => {
    window.reda.getVersion().then(setVersion, onError);
  }, [onError]);
  const canCheck = ['idle', 'latest', 'failed'].includes(state.phase);

  return (
    <section>
      <h3 className="mt-6 font-semibold">Updates</h3>
      <p className="mt-1">
        Reda {version}. <span className="text-muted-foreground">{describe(state)}</span>
      </p>
      <label className="mt-2 flex items-center gap-2">
        <input
          type="checkbox"
          checked={automatic}
          onChange={({ target }) => onChangeAutomatic(target.checked)}
        />
        Look for a new version on GitHub when Reda starts
      </label>
      {canCheck && (
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => window.reda.checkForUpdates().catch(onError)}
        >
          Look now
        </Button>
      )}
      {state.phase === 'ready' && (
        <Button
          size="sm"
          className="mt-2"
          onClick={() => window.reda.restartToUpdate().catch(onError)}
        >
          Restart and update
        </Button>
      )}
    </section>
  );
}
