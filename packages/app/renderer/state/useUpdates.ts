/**
 * What the interface knows about new versions of Reda.
 */

import { useEffect, useState } from 'react';
import type { UpdateState } from '../../shared/api.ts';

/** Returns the newest update state. */
export function useUpdates(): UpdateState {
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  useEffect(() => {
    let active = true;
    const stop = window.reda.onUpdateState(setState);
    window.reda.getUpdateState().then(
      (current) => active && setState(current),
      // Without an answer the state stays "idle", which is harmless.
      () => {},
    );
    return () => {
      active = false;
      stop();
    };
  }, []);
  return state;
}
