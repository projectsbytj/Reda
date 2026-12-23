/**
 * Recognises a DOI: the permanent number of a paper, book or data set.
 */

const DOI = /^(?:(?:https?:\/\/)?(?:dx\.|www\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[^\s"<>{}\\]+)$/i;

/**
 * Returns the DOI if the text is nothing but a DOI, with or without its web address.
 * Text that only contains one somewhere is not enough, because it is normal text.
 */
export function findDoi(text: string): string | null {
  const trimmed = text.trim();
  const doi = DOI.exec(trimmed)?.[1];
  if (!doi) return null;
  // A full stop or comma at the end belongs to the sentence it was copied from.
  const clean = doi.replace(/[.,;]+$/, '');
  if (!/^(?:https?:|dx\.|www\.|doi\.org)/i.test(trimmed)) return clean;
  try {
    return decodeURIComponent(clean.replace(/[?#].*$/, ''));
  } catch {
    return clean;
  }
}
