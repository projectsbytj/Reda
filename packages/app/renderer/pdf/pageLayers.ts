/**
 * What lies on top of the picture of a PDF page: its text, invisible, so that it can be selected
 * and marked, and its links.
 */

import { TextLayer, type PDFPageProxy, type PageViewport } from 'pdfjs-dist';
import {
  readPageText,
  webAddress,
  type PageText,
  type PiecePoint,
  type PieceRange,
  type TextPiece,
} from '@reda/core/browser';

/** A link that was clicked: a web address that may be opened, or a place in the document. */
export type PdfLink =
  { kind: 'web'; address: string } | { kind: 'place'; destination: string | unknown[] };

export interface PageLayers {
  text: HTMLDivElement;
  links: HTMLDivElement;
  pieces: TextPiece[];
  /** The element of every piece. Empty pieces have one too, but it is not on the page. */
  spans: readonly HTMLElement[];
  /** How far the page is turned, in degrees. */
  rotation: number;
  /** The same pieces, prepared for searching. */
  words: PageText;
}

/** Reads the pieces of text on a page. */
export async function readPieces(page: PDFPageProxy) {
  const content = await page.getTextContent();
  const pieces = content.items.flatMap((item) =>
    'str' in item ? [{ text: item.str, endsLine: item.hasEOL }] : [],
  );
  return { content, pieces };
}

/**
 * Creates the layers of a page. They keep the right size by themselves, as long as the page
 * keeps this viewport.
 */
export async function createLayers(
  page: PDFPageProxy,
  viewport: PageViewport,
  onLink: (link: PdfLink) => void,
): Promise<PageLayers> {
  const [{ content, pieces }, annotations] = await Promise.all([
    readPieces(page),
    page.getAnnotations(),
  ]);
  const text = document.createElement('div');
  text.className = 'pdf-text';
  // pdf.js sizes the letters with this variable.
  text.style.setProperty('--total-scale-factor', String(viewport.scale));
  const layer = new TextLayer({ textContentSource: content, container: text, viewport });
  await layer.render();

  const links = document.createElement('div');
  links.className = 'pdf-links';
  for (const annotation of annotations as Record<string, unknown>[]) {
    const element = linkElement(annotation, viewport, onLink);
    if (element) links.append(element);
  }
  return {
    text,
    links,
    pieces,
    spans: layer.textDivs,
    rotation: viewport.rotation,
    words: readPageText(pieces),
  };
}

/**
 * Creates the area of one link, or null for anything else on the page: forms, notes, and links
 * to files, programs or scripts, which Reda never follows.
 */
function linkElement(
  annotation: Record<string, unknown>,
  viewport: PageViewport,
  onLink: (link: PdfLink) => void,
): HTMLElement | null {
  const { subtype, url, dest, rect } = annotation;
  if (subtype !== 'Link' || !Array.isArray(rect)) return null;
  let link: PdfLink;
  if (typeof url === 'string') {
    const address = webAddress(url);
    if (!address) return null;
    link = { kind: 'web', address };
  } else if (typeof dest === 'string' || Array.isArray(dest)) {
    link = { kind: 'place', destination: dest as string | unknown[] };
  } else {
    return null;
  }
  const [left, bottom, right, top] = rect as [number, number, number, number];
  // The page can be turned, so either corner can be the upper left one.
  const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
  const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
  const button = document.createElement('button');
  button.type = 'button';
  button.title = link.kind === 'web' ? link.address : 'Go to this place in the PDF';
  button.style.left = `${Math.min(x1, x2)}px`;
  button.style.top = `${Math.min(y1, y2)}px`;
  button.style.width = `${Math.abs(x2 - x1)}px`;
  button.style.height = `${Math.abs(y2 - y1)}px`;
  button.addEventListener('click', () => onLink(link));
  return button;
}

/** Returns the characters of a page as a range of the browser, or null if they are not there. */
export function rangeOf(
  { spans }: PageLayers,
  { piece, from, to }: PieceRange,
): StaticRange | null {
  const node = spans[piece]?.firstChild;
  if (!node?.isConnected) return null;
  return new StaticRange({
    startContainer: node,
    startOffset: from,
    endContainer: node,
    endOffset: to,
  });
}

/** Finds which part of a page is selected; null if nothing is. */
export function selectedPart(
  { spans }: PageLayers,
  range: Range,
): { from: PiecePoint; to: PiecePoint } | null {
  let from: PiecePoint | null = null;
  let to: PiecePoint | null = null;
  spans.forEach((span, piece) => {
    const node = span.firstChild;
    if (!node || !range.intersectsNode(node)) return;
    from ??= { piece, offset: range.startContainer === node ? range.startOffset : 0 };
    to = { piece, offset: range.endContainer === node ? range.endOffset : Infinity };
  });
  return from && to && { from, to };
}
