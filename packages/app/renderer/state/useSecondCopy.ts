/**
 * What the interface knows about the second copy of the open project.
 */

import { useEffect, useState } from 'react';
import { describeOldCopy, type SecondCopyState } from '@reda/core/browser';

/** How often the age of the last copy is worked out again. */
const TICK_MS = 10 * 60_000;

export interface SecondCopy {
  /** Null until the first answer. */
  state: SecondCopyState | null;
  /** A warning for the status bar, or null. */
  warning: string | null;
}

/** Returns the newest state. */
export function useSecondCopy(): SecondCopy {
  const [state, setState] = useState<SecondCopyState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let hasNews = false;
    const stop = window.reda.onSecondCopy((next) => {
      hasNews = true;
      setState(next);
      setNow(Date.now());
    });
    window.reda.getSecondCopy().then(
      // News that arrived in the meantime is newer than this answer.
      (current) => !hasNews && setState(current),
      // Without an answer, the settings show no copies, which is harmless.
      () => {},
    );
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => {
      hasNews = true;
      stop();
      clearInterval(timer);
    };
  }, []);
  return { state, warning: state && describeOldCopy(state, now) };
}
