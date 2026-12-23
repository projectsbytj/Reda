/**
 * The answer to a request for an image of a document. The interface uses it too, so this
 * file must not import anything from Node.js.
 */

import type { ImageType } from './imageTypes.ts';

export type ImageResult =
  | {
      status: 'found';
      /** The file, relative to the project folder. The document may leave out its ending. */
      file: string;
      type: ImageType;
      bytes: Uint8Array;
    }
  /** Outside: not in the project folder. Unsupported: too large, or no PNG, JPG or PDF. */
  | { status: 'missing' | 'outside' | 'unsupported' };
