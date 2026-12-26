/**
 * What the visual view needs from the app around it, apart from pictures.
 */

import { Facet } from '@codemirror/state';
import type { PlacedTarget, Range } from '@reda/core/browser';

export interface DocumentHost {
  /** Opens the panel with the settings of the document. */
  openSettings: () => void;
  /** Shows what a reference points to, which can be in another file. */
  goToTarget: (target: PlacedTarget) => void;
  /** Lets the user choose another target for the reference at a place. */
  changeReference: (reference: Range) => void;
  /** Shows a value in the panel where it can be changed. */
  openValue: (command: string) => void;
  /** Lets the user add a source to the citation at a place. */
  addSource: (citation: Range) => void;
  /** Says something that the user has to know, and that stays until it was read. */
  tell: (message: string) => void;
}

/** Gives the visual view its DocumentHost. */
export const documentHost = Facet.define<DocumentHost, DocumentHost | null>({
  combine: ([host]) => host ?? null,
});
