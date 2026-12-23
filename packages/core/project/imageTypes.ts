/**
 * The image types that LaTeX can read, recognised by how their files start. The contents
 * decide, because a name can have the wrong ending.
 */

export type ImageType = 'png' | 'jpg' | 'pdf';

/** Enough for any photo or drawing. More would make the PDF unusable. */
export const MAX_IMAGE_BYTES = 100 * 1024 * 1024;

const STARTS: readonly { type: ImageType; start: readonly number[] }[] = [
  { type: 'png', start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'jpg', start: [0xff, 0xd8, 0xff] },
  { type: 'pdf', start: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
];

/** Returns the type of an image, or null if LaTeX cannot read it. */
export function imageTypeOf(bytes: Uint8Array): ImageType | null {
  const found = STARTS.find(({ start }) => start.every((byte, index) => bytes[index] === byte));
  return found?.type ?? null;
}
