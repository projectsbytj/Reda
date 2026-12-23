/**
 * Tests for the auto-compile scheduler, with a fake clock so that seconds take no time.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoCompiler } from './autoCompile.ts';

const COMPILE_TIME = 5000;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Creates a scheduler that records when it saves and compiles. */
function createScheduler(compile?: () => Promise<void>) {
  const events: string[] = [];
  const start = Date.now();
  const note = (event: string) => events.push(`${(Date.now() - start) / 1000} ${event}`);
  const onError = vi.fn();
  const scheduler = new AutoCompiler({
    save: async () => void note('save'),
    compile:
      compile ??
      (async () => {
        note('start');
        await new Promise((resolve) => setTimeout(resolve, COMPILE_TIME));
        note('end');
      }),
    onError,
  });
  return { scheduler, events, onError };
}

describe('AutoCompiler', () => {
  it('follows the timeline from the specification', async () => {
    const { scheduler, events } = createScheduler();
    scheduler.onEdit(); // t = 0: last keystroke
    await vi.advanceTimersByTimeAsync(4000);
    expect(events).toEqual(['3 save', '3 start']);

    scheduler.onEdit(); // t = 4: the user types during compile 1
    await vi.advanceTimersByTimeAsync(3500);
    expect(events).toHaveLength(2); // t = 7.5: the countdown ended, nothing else started

    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.slice(2)).toEqual(['8 end', '8 save', '8 start', '13 end']);
  });

  it('restarts the countdown on every keystroke', async () => {
    const { scheduler, events } = createScheduler();
    for (let i = 0; i < 5; i++) {
      scheduler.onEdit();
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000); // 3 s after the last keystroke at t = 8
    expect(events).toEqual(['11 save', '11 start']);
  });

  it('runs only one extra compile for many edits during a compile', async () => {
    const { scheduler, events } = createScheduler();
    scheduler.setDelay(1000);
    scheduler.compileNow();
    for (let i = 0; i < 3; i++) {
      scheduler.onEdit();
      await vi.advanceTimersByTimeAsync(1200);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.filter((event) => event.endsWith('start'))).toHaveLength(2);
  });

  it('keeps working after a compile fails unexpectedly', async () => {
    const compile = vi.fn().mockRejectedValueOnce(new Error('broken')).mockResolvedValue(undefined);
    const { scheduler, onError } = createScheduler(compile);
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledOnce();
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it('does not compile after cancel', async () => {
    const { scheduler, events } = createScheduler();
    scheduler.onEdit();
    scheduler.cancel();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events).toEqual([]);
  });

  it('finishes waiting edits and running compiles before it says so', async () => {
    const { scheduler, events } = createScheduler();
    const finished = vi.fn();
    await scheduler.finish(); // nothing to do
    scheduler.onEdit();
    void scheduler.finish().then(finished);
    await vi.advanceTimersByTimeAsync(1000);
    scheduler.compileNow(); // remembered, so it belongs to it too
    await vi.advanceTimersByTimeAsync(5000);
    expect(finished).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(finished).toHaveBeenCalledOnce();
    expect(events).toEqual(['0 save', '0 start', '5 end', '5 save', '5 start', '10 end']);
  });
});
