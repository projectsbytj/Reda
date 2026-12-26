/**
 * What Reda knows about a complete document after a compile. In its own file, because the
 * interface uses this type and must not import anything that uses the file system.
 */

/** A source that the document can cite. */
export interface BibliographyEntry {
  key: string;
  author: string;
  title: string;
  year: string;
}

export interface DocumentInfo {
  /** The main document, relative to the project folder. */
  rootFile: string;
  /** The main document and all files that it includes, with their text. */
  sources: { file: string; text: string }[];
  /**
   * Packages and classes that are files of the project (.sty and .cls), because they can have
   * settings of the document too. They are no part of its text.
   */
  styles?: { file: string; text: string }[];
  /** The number of each label, as LaTeX printed it. */
  labels: Record<string, string>;
  /** What LaTeX printed for each source, such as "3" or "Miller, 2020". */
  citations: Record<string, string>;
  bibliography: BibliographyEntry[];
}
