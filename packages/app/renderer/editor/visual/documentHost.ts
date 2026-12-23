/**
 * What the visual view needs from the app around it, apart from pictures.
 */

import { Facet } from '@codemirror/state';

export interface DocumentHost {
  /** Opens the panel with the settings of the document. */
  openSettings: () => void;
}

/** Gives the visual view its DocumentHost. */
export const documentHost = Facet.define<DocumentHost, DocumentHost | null>({
  combine: ([host]) => host ?? null,
});
