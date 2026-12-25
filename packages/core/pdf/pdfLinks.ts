/**
 * Links in a PDF: where a link inside the document goes, and which web addresses may be opened.
 */

/** A place that a link goes to. */
export interface LinkPlace {
  /** The page as the PDF names it: a number counted from 0, or a reference that pdf.js knows. */
  page: unknown;
  /** In the coordinates of the PDF, which start at the bottom; null if the link does not say. */
  left: number | null;
  top: number | null;
}

/** Where the left and top edges are in each kind of destination; the page and kind are 0 and 1. */
const EDGES: Record<string, { left?: number; top?: number }> = {
  XYZ: { left: 2, top: 3 },
  Fit: {},
  FitB: {},
  FitH: { top: 2 },
  FitBH: { top: 2 },
  FitV: { left: 2 },
  FitBV: { left: 2 },
  FitR: { left: 2, top: 5 },
};

/**
 * Reads a destination as pdf.js gives it, such as `[page, { name: 'XYZ' }, 72, 598, null]`. Its
 * page size is left out on purpose: following a link should not change the size that was chosen.
 *
 * @returns null if it is damaged.
 */
export function readDestination(destination: unknown): LinkPlace | null {
  if (!Array.isArray(destination)) return null;
  const parts: unknown[] = destination;
  const { name } = Object(parts[1]) as { name?: unknown };
  const edges = typeof name === 'string' && Object.hasOwn(EDGES, name) ? EDGES[name] : null;
  if (!edges || parts[0] === null || parts[0] === undefined) return null;
  const at = (index: number | undefined) => {
    const value = index === undefined ? null : parts[index];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  return { page: parts[0], left: at(edges.left), top: at(edges.top) };
}

/**
 * Checks an address from a PDF, which can come from anyone. Only web pages and mail are allowed:
 * other kinds of address can open files or start programs.
 *
 * @returns The complete address exactly as it will be opened, or null if it is not allowed.
 */
export function webAddress(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  // Some mail programs attach a file from the computer when the address names one.
  if (url.protocol === 'mailto:' && !/[?&]attach/i.test(decoded(url.search))) return url.href;
  return null;
}

/** Decodes "%61" and similar; text that is not valid stays as it is. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
