/**
 * Tests which pasted texts count as a DOI.
 */

import { describe, expect, it } from 'vitest';
import { findDoi } from './doi.ts';

describe('findDoi', () => {
  it.each([
    ['10.1038/171737a0', '10.1038/171737a0'],
    [' https://doi.org/10.1038/171737a0\n', '10.1038/171737a0'],
    ['http://dx.doi.org/10.1038/171737a0?x=1#top', '10.1038/171737a0'],
    ['doi.org/10.1038/171737a0', '10.1038/171737a0'],
    ['DOI: 10.1038/171737a0.', '10.1038/171737a0'],
    ['https://doi.org/10.1002/(SICI)1097%3A1%3C1', '10.1002/(SICI)1097:1<1'],
    ['10.1000/a_b;c(d)', '10.1000/a_b;c(d)'],
  ])('%s', (text, doi) => {
    expect(findDoi(text)).toBe(doi);
  });

  it.each([
    '',
    'see 10.1038/171737a0',
    '10.1038/171737a0 and more',
    '10.5/7',
    'https://example.com/10.1038/171737a0',
    '\\href{10.1038/171737a0}',
  ])('is not only a DOI: %s', (text) => {
    expect(findDoi(text)).toBeNull();
  });
});
