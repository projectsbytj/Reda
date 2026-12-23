/**
 * Tests when automatic versions are saved.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VersionTimer } from './versionTimer.ts';

const MINUTE = 60_000;
const record = vi.fn(async () => {});

beforeEach(() => {
  vi.useFakeTimers();
  record.mockClear();
});
afterEach(() => vi.useRealTimers());

it('saves every ten minutes while someone is working, and not without changes', () => {
  const timer = new VersionTimer(record);
  // A change every minute must not push the version further and further away.
  for (let minute = 0; minute < 25; minute++) {
    timer.onChange();
    vi.advanceTimersByTime(MINUTE);
  }
  expect(record).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(10 * MINUTE);
  expect(record).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(100 * MINUTE);
  expect(record).toHaveBeenCalledTimes(3);
});

it('saves at the end only if something has changed', async () => {
  const timer = new VersionTimer(record);
  await timer.finish();
  expect(record).not.toHaveBeenCalled();
  timer.onChange();
  await timer.finish();
  vi.advanceTimersByTime(100 * MINUTE);
  expect(record).toHaveBeenCalledTimes(1);
});
