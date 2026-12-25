/**
 * Reads the HTML of the clipboard into the plain objects that @reda/core works with.
 *
 * DOMParser makes a document that is not part of the page: no script in it runs and no picture
 * is loaded. Only names, attributes and texts are copied out of it, and the HTML itself is never
 * put into the editor.
 */

import type { PastedNode } from '@reda/core/browser';

/** The attributes that say something about the text. */
const ATTRIBUTES = [
  'alt',
  'aria-level',
  'aria-roledescription',
  'class',
  'colspan',
  'content',
  'data-aria-level',
  'data-listid',
  'datetime',
  'display',
  'encoding',
  'height',
  'href',
  'id',
  'name',
  'role',
  'rowspan',
  'start',
  'style',
  'type',
  'width',
];

/** Parses the HTML that another program put on the clipboard. */
export function readClipboardTree(html: string): PastedNode {
  return copyNode(new DOMParser().parseFromString(html, 'text/html').documentElement) ?? '';
}

function copyNode(node: Node): PastedNode | null {
  if (node instanceof Text) return node.data;
  if (node instanceof Comment) return { comment: node.data };
  if (!(node instanceof Element)) return null;
  const attributes: Record<string, string> = {};
  for (const name of ATTRIBUTES) {
    const value = node.getAttribute(name);
    if (value !== null) attributes[name] = value;
  }
  const children = [...node.childNodes].flatMap((child) => copyNode(child) ?? []);
  return { tag: node.nodeName.toLowerCase(), attributes, children };
}
