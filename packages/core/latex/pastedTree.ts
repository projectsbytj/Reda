/**
 * The form in which formatted text from the clipboard reaches @reda/core.
 *
 * The interface parses the HTML in a document that is never shown, and copies only names,
 * attributes and texts into these plain objects. So the rules here need no browser, and nothing
 * of the copied page can run or load anything.
 */

/** An element of the copied page. */
export interface PastedElement {
  /** The name in small letters, such as "p" or "m:omath". */
  tag: string;
  attributes: Readonly<Record<string, string>>;
  children: readonly PastedNode[];
}

/** A comment. Word hides its equations and its conditions in them. */
export interface PastedComment {
  comment: string;
}

export type PastedNode = string | PastedElement | PastedComment;

/** True for an element, and not for text or a comment. */
export const isElement = (node: PastedNode): node is PastedElement =>
  typeof node !== 'string' && 'tag' in node;

/** The classes of an element. */
export const classOf = (element: PastedElement) => element.attributes.class ?? '';

const styles = new WeakMap<PastedElement, ReadonlyMap<string, string>>();

/**
 * Reads the style attribute.
 *
 * The browser itself drops the rules that only Word knows, such as "mso-list", so this cannot
 * be left to it.
 */
export function styleOf(element: PastedElement): ReadonlyMap<string, string> {
  const known = styles.get(element);
  if (known) return known;
  const rules = new Map<string, string>();
  for (const rule of (element.attributes.style ?? '').split(';')) {
    const colon = rule.indexOf(':');
    if (colon === -1) continue;
    const value = rule
      .slice(colon + 1)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    rules.set(rule.slice(0, colon).trim().toLowerCase(), value);
  }
  styles.set(element, rules);
  return rules;
}

/** All text in a part of the page, without comments. */
export function textOf(node: PastedNode): string {
  if (typeof node === 'string') return node;
  return isElement(node) ? node.children.map(textOf).join('') : '';
}

/** Finds the first element, from the outside to the inside, that fulfils a condition. */
export function findElement(
  node: PastedNode,
  isWanted: (element: PastedElement) => boolean,
): PastedElement | null {
  if (!isElement(node)) return null;
  if (isWanted(node)) return node;
  for (const child of node.children) {
    const found = findElement(child, isWanted);
    if (found) return found;
  }
  return null;
}
