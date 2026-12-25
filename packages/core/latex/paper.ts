/**
 * The two paper sizes that Reda offers, and which one people use where.
 */

import { changeSetting, readSettingsOf } from './documentSettings.ts';

/** The options of \documentclass for them. */
export const PAPERS = ['letterpaper', 'a4paper'] as const;
export type Paper = (typeof PAPERS)[number];

/** The countries that write on US Letter, by the Unicode list of regions (CLDR). */
const LETTER = new Set('US CA MX PH PR GU VI AS MP BZ CL CO CR GT NI PA SV VE'.split(' '));

/** Checks a value that comes from the interface or from a file. */
export function isPaper(value: unknown): value is Paper {
  return PAPERS.some((paper) => paper === value);
}

/**
 * Chooses the paper for the region of a computer.
 *
 * @param country Two letters such as "US"; empty if the system does not say it.
 * @param locale The language of the system such as "en-US", used without a country.
 */
export function paperForRegion(country: string, locale: string): Paper {
  // A locale can have a script too, as in "sr-Latn-RS".
  const region = country || /[-_]([A-Z]{2})(?![a-zA-Z])/i.exec(locale)?.[1] || '';
  return LETTER.has(region.toUpperCase()) ? 'letterpaper' : 'a4paper';
}

/** Sets the paper of a complete document, in the same way as the settings panel. */
export function withPaper(text: string, paper: Paper): string {
  if (readSettingsOf(text)?.paper.value === paper) return text;
  const changes = changeSetting(text, 'paper', paper)?.changes ?? [];
  return changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}
