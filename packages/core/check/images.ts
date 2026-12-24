/**
 * Finds out which images of a document are too coarse for their size in the PDF.
 */

import { findCommands } from '../latex/commands.ts';
import type { DocumentInfo } from '../project/documentInfo.ts';
import type { BlurryImage } from './checkDocument.ts';
import { SHARP_RESOLUTION } from './checkDocument.ts';

/** An image as the PDF shows it. */
export interface PrintedImage {
  /** Dots of the image. */
  width: number;
  height: number;
  /** Dots per inch on paper, in the direction with fewer of them. */
  resolution: number;
}

export interface ImageSize {
  width: number;
  height: number;
}

/** Reads the size of a PNG or JPEG image from its first bytes; null for other files. */
export function imageSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    // These hold the size. The others in this range hold tables.
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

/**
 * Finds the images that are printed too coarsely.
 *
 * The PDF has no names of files, but an image keeps its number of dots there. Two images of
 * the same size share the coarser value.
 *
 * @param sizeOf Reads the size of an image of the document.
 */
export async function findBlurry(
  info: DocumentInfo,
  printed: readonly PrintedImage[],
  sizeOf: (file: string, name: string) => Promise<ImageSize | null>,
): Promise<BlurryImage[]> {
  const coarse = printed.filter(({ resolution }) => resolution < SHARP_RESOLUTION);
  if (coarse.length === 0) return [];
  const commands = info.sources.flatMap(({ file, text }) =>
    findCommands(text, /^includegraphics\*?$/).flatMap(({ from, args }) =>
      args[0] ? [{ file, from, name: text.slice(args[0].from, args[0].to).trim() }] : [],
    ),
  );
  const found = await Promise.all(
    commands.map(async (command) => {
      const size = await sizeOf(command.file, command.name);
      const same = coarse.filter(
        ({ width, height }) => width === size?.width && height === size.height,
      );
      const resolution = Math.min(...same.map((image) => image.resolution));
      return same.length > 0 ? [{ ...command, resolution }] : [];
    }),
  );
  return found.flat();
}
