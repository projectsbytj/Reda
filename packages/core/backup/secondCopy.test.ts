/**
 * Tests what the status bar says about the second copy.
 */

import { describe, expect, it } from 'vitest';
import { describeOldCopy, type SecondCopyState } from './secondCopy.ts';

const DAY = 24 * 60 * 60_000;
const NOW = 1000 * DAY;
const state = (changes: Partial<SecondCopyState>): SecondCopyState => ({
  isOn: true,
  folder: '/copies',
  isCopying: false,
  lastCopy: null,
  since: NOW - 10 * DAY,
  problem: null,
  isWaiting: false,
  leftOut: [],
  isSameDisk: false,
  ...changes,
});

describe('the age of the last copy', () => {
  it('is only shown after a day', () => {
    expect(describeOldCopy(state({ lastCopy: NOW - DAY + 1 }), NOW)).toBeNull();
    expect(describeOldCopy(state({ lastCopy: NOW - DAY }), NOW)).toBe(
      'Last second copy: 1 day ago',
    );
    expect(describeOldCopy(state({ lastCopy: NOW - 3.9 * DAY }), NOW)).toBe(
      'Last second copy: 3 days ago',
    );
  });

  it('says so if there was never one, and nothing while it is off or running', () => {
    expect(describeOldCopy(state({}), NOW)).toBe('No second copy yet');
    expect(describeOldCopy(state({ since: null }), NOW)).toBeNull();
    expect(describeOldCopy(state({ isOn: false }), NOW)).toBeNull();
    expect(describeOldCopy(state({ isCopying: true }), NOW)).toBeNull();
  });
});
