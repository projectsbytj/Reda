/**
 * Tells TypeScript that the preload bridge adds window.reda to the page.
 */

import type { RedaApi } from '../shared/api.ts';

declare global {
  interface Window {
    reda: RedaApi;
  }
}
