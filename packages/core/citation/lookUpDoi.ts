/**
 * Asks doi.org about a source. Only the DOI is sent, nothing about the document.
 */

import { ProjectFileError } from '../project/projectFiles.ts';
import type { SourceFacts } from './bibEntry.ts';

/** The part of fetch that is needed. The app passes Electron's, which knows the proxy. */
export type Fetch = (
  url: string,
  options: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/** Some publishers need about ten seconds to answer. */
const TIMEOUT_MS = 30_000;

/** Returns the facts about a source. Throws a readable message if that is not possible. */
export async function lookUpDoi(doi: string, fetch: Fetch): Promise<SourceFacts> {
  const address = `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
  let response: Awaited<ReturnType<Fetch>>;
  try {
    response = await fetch(address, {
      headers: { Accept: 'application/vnd.citationstyles.csl+json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ProjectFileError(
      'The source could not be looked up, because doi.org did not answer. Check your internet connection and paste the DOI again.',
    );
  }
  if (response.status === 404) {
    throw new ProjectFileError(`doi.org does not know ${doi}. Check it for typing mistakes.`);
  }
  if (response.status === 429 || response.status >= 500) {
    throw new ProjectFileError('doi.org is busy. Wait a minute and paste the DOI again.');
  }
  const facts: unknown = response.ok ? await response.json().catch(() => null) : null;
  if (typeof facts !== 'object' || facts === null || Array.isArray(facts)) {
    throw new ProjectFileError(`doi.org has no details about ${doi} that Reda can use.`);
  }
  return facts as SourceFacts;
}
