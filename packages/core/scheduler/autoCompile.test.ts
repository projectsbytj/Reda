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
    // t = 7.5: the countdown ended. The text is saved, but nothing else started.
    expect(events.slice(2)).toEqual(['7 save']);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.slice(3)).toEqual(['8 end', '8 save', '8 start', '13 end']);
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
    expect(events).toEqual(['0 save', '0 start', '1 save', '5 end', '5 save', '5 start', '10 end']);
  });
});

/** A scheduler whose compiles take the given times, in seconds, unless they are stopped. */
function createCompiles(...seconds: number[]) {
  const events: string[] = [];
  const start = Date.now();
  const note = (event: string) => events.push(`${(Date.now() - start) / 1000} ${event}`);
  const save = vi.fn(async () => {});
  const onError = vi.fn();
  let hasUnsaved = true;
  const scheduler = new AutoCompiler({
    save,
    hasUnsaved: () => hasUnsaved,
    onError,
    compile: async (signal) => {
      note('start');
      const time = seconds.shift() ?? 1;
      const isDone = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(true), time * 1000);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve(false);
        });
      });
      note(isDone ? 'end' : 'stopped');
      return isDone;
    },
  });
  return {
    scheduler,
    events,
    save,
    onError,
    setUnsaved: (value: boolean) => (hasUnsaved = value),
  };
}

describe('AutoCompiler with a compile that takes long', () => {
  it('stops an endless one for a newer text, but not at once', async () => {
    const { scheduler, events } = createCompiles(1000, 1);
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(5000);
    scheduler.onEdit(); // the correction
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events).toEqual(['0 start', '20 stopped', '20 start', '21 end']);
  });

  it('never stops one without a newer text', async () => {
    const { scheduler, events, setUnsaved } = createCompiles(100);
    scheduler.compileNow();
    setUnsaved(false);
    await vi.advanceTimersByTimeAsync(50_000);
    scheduler.compileOnRequest(); // Ctrl+S, but there is nothing new
    await vi.advanceTimersByTimeAsync(100_000);
    expect(events).toEqual(['0 start', '100 end']);
  });

  it('counts from the last download', async () => {
    const { scheduler, events } = createCompiles(1000);
    scheduler.compileNow();
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(15_000);
    scheduler.onDownload();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.slice(0, 2)).toEqual(['0 start', '35 stopped']);
  });

  it('gives a long document twice the time of its last compile', async () => {
    const { scheduler, events } = createCompiles(30, 50);
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(30_000);
    scheduler.compileNow();
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(events).toEqual(['0 start', '30 end', '30 start', '80 end', '80 start']);
  });

  it('lets an unknown long document finish while the user goes on typing', async () => {
    const { scheduler, events } = createCompiles(...Array<number>(9).fill(50));
    for (let i = 0; i < 40; i++) {
      scheduler.onEdit();
      await vi.advanceTimersByTimeAsync(5000);
    }
    expect(events.slice(0, 6)).toEqual([
      '3 start',
      '23 stopped',
      '23 start',
      '63 stopped',
      '63 start',
      '113 end',
    ]);
  });

  it('does not try to save again and again in a conflict', async () => {
    const { scheduler, events, save, onError } = createCompiles(10);
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(1000);
    save.mockRejectedValue(new Error('conflict'));
    scheduler.compileNow();
    const finished = vi.fn();
    void scheduler.finish().then(finished);
    await vi.advanceTimersByTimeAsync(100_000);
    // At the start, during the compile and after it.
    expect(save).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(events).toEqual(['0 start', '10 end']);
    expect(finished).toHaveBeenCalledOnce();
  });

  it('does not wait for the old document when another one opens', async () => {
    const { scheduler, events } = createCompiles(1000, 1);
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.cancel();
    scheduler.compileNow();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(events).toEqual(['0 start', '2 stopped', '2 start', '3 end']);
  });

  it('runs another task alone and does not stop it for an edit', async () => {
    const { scheduler, events } = createCompiles(1, 1);
    scheduler.onEdit();
    const task = vi.fn(() => new Promise<string>((done) => setTimeout(done, 40_000, 'made')));
    const result = scheduler.runAlone(task);
    await vi.advanceTimersByTimeAsync(2000);
    expect(events).toEqual(['0 start', '1 end']);
    expect(task).toHaveBeenCalledOnce();
    scheduler.onEdit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await result).toBe('made');
    expect(events.slice(2)).toEqual(['41 start', '42 end']);
  });
});
