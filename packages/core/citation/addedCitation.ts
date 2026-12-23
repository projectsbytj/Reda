/**
 * The result of adding a source. In its own file, because the interface uses this type and
 * must not import anything that uses the file system.
 */

/** The line that shows the list of references in the PDF. */
export interface Bibliography {
  /** Name of the list, without ".bib". */
  name: string;
  /** The style to set, or null if the document sets one. */
  style: string | null;
}

/** A source that is now in the list. */
export interface AddedCitation {
  /** The name for \cite. */
  key: string;
  /** The .bib file, relative to the project folder. */
  list: string;
  /** What the main document still needs; null if it has a list already. */
  bibliography: Bibliography | null;
  /** The main document, if it needs that. */
  missingIn: string | null;
}
