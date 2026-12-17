/**
 * The Phase 0 screen: shows version numbers fetched through the preload bridge.
 *
 * If the numbers appear, then the window, React, the bridge and the main process all
 * work together. Phase 1 replaces this screen with the editor.
 */

import { useEffect, useState } from 'react';
import type { AppInfo } from '../shared/api.ts';

/** The whole interface. */
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Ask once, after the first draw. Failures are shown instead of hidden.
  useEffect(() => {
    window.reda.getAppInfo().then(setInfo, (reason: unknown) => setError(String(reason)));
  }, []);

  return (
    <main>
      <h1>Reda</h1>
      <p>The scaffold works. The editor arrives in Phase 1.</p>
      {error && <p role="alert">Could not reach the main process: {error}</p>}
      {info && (
        <dl>
          <dt>Reda</dt>
          <dd>{info.appVersion}</dd>
          <dt>Electron</dt>
          <dd>{info.electronVersion}</dd>
          <dt>Chromium</dt>
          <dd>{info.chromeVersion}</dd>
          <dt>Node.js</dt>
          <dd>{info.nodeVersion}</dd>
          <dt>Platform</dt>
          <dd>{info.platform}</dd>
        </dl>
      )}
    </main>
  );
}
