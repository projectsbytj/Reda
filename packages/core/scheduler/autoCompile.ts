/**
 * Decides when to save and when to compile while the user works.
 *
 * - Every keystroke restarts a countdown.
 * - When it ends, save and compile. While a compile is running, only save, and remember to
 *   compile again.
 * - When a compile finishes and something was remembered, compile once more.
 *
 * So the text is always saved after a pause, there is never more than one compile at a time, and
 * compiles cannot pile up.
 *
 * A mistake can make LaTeX run forever, and the correction would then wait for the time limit.
 * So a newer text may stop a compile that takes too long, but only after some patience: a long
 * document must be able to finish. See #patience.
 */

import { DEFAULT_COMPILE_LIMIT_MS, slowAfter } from '../compiler/compileLimit.ts';

/** Countdown after the last keystroke, unless the user chose another time. */
export const DEFAULT_COMPILE_DELAY_MS = 3000;

/** What the scheduler needs from the app. */
export interface AutoCompileOptions {
  delayMs?: number;
  /** Saves the open file, so the compiler reads the same text that Git and Claude see. */
  save: () => Promise<void>;
  /** True when the open file has edits that are not saved. */
  hasUnsaved?: () => boolean;
  /**
   * Compiles and shows the result. When the signal is aborted, it must stop the compiler and
   * show nothing. Returns true if there is a new PDF.
   */
  compile: (signal: AbortSignal) => Promise<boolean | void>;
  /** Called when saving or compiling fails unexpectedly. */
  onError: (error: unknown) => void;
}

/** Runs the countdown and makes sure only one compile runs at a time. */
export class AutoCompiler {
  readonly #options: AutoCompileOptions;
  #delayMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  /** True while the countdown runs, so there are edits that were not compiled yet. */
  #waiting = false;
  /** Those who want to know when nothing is left to do; see finish. */
  #onIdle: (() => void)[] = [];
  /** True when a compile was requested while another one was running. */
  #dirty = false;

  /** Stops the compile that is running now; undefined during anything else. */
  #stop: AbortController | undefined;
  /** When this compile started, or downloaded something for the last time. */
  #clockStart = 0;
  #patienceTimer: ReturnType<typeof setTimeout> | undefined;
  #limitMs = DEFAULT_COMPILE_LIMIT_MS;
  /** How long the last compile that made a PDF took. */
  #lastGoodMs = 0;
  /** How many compiles in a row were stopped for a newer text. */
  #replaced = 0;

  constructor(options: AutoCompileOptions) {
    this.#options = options;
    this.#delayMs = options.delayMs ?? DEFAULT_COMPILE_DELAY_MS;
  }

  /** Changes the countdown; it applies from the next keystroke. */
  setDelay(delayMs: number): void {
    this.#delayMs = delayMs;
  }

  /** Changes the time limit of a compile, which decides when one counts as slow. */
  setLimit(limitMs: number): void {
    this.#limitMs = limitMs;
  }

  /** Call on every edit: restarts the countdown. */
  onEdit(): void {
    clearTimeout(this.#timer);
    this.#waiting = true;
    this.#timer = setTimeout(() => this.compileNow(), this.#delayMs);
  }

  /** Call when the running compile downloads something, which can take long. */
  onDownload(): void {
    this.#clockStart = Date.now();
    this.#watchPatience();
  }

  /**
   * Saves and compiles without waiting, because something has changed. If a compile is running,
   * the new one follows it.
   */
  compileNow(): void {
    clearTimeout(this.#timer);
    this.#waiting = false;
    if (!this.#running) {
      void this.#run((signal) => this.#options.compile(signal));
      return;
    }
    this.#dirty = true;
    // The compile that follows saves too, but it can be minutes away. A conflict stops both,
    // and neither of them tries again by itself.
    this.#options.save().catch(this.#options.onError);
    this.#watchPatience();
  }

  /**
   * Saves and compiles because the user asks for it (Ctrl+S). Does nothing when the running
   * compile already has the newest text: it would only run twice.
   */
  compileOnRequest(): void {
    const hasNews = this.#waiting || (this.#options.hasUnsaved?.() ?? true);
    if (!this.#running || hasNews) this.compileNow();
  }

  /**
   * Compiles edits that still wait for the countdown, and resolves when no compile is running
   * or remembered. For actions that need the newest PDF, such as saving it.
   */
  finish(): Promise<void> {
    if (this.#waiting) this.compileNow();
    if (!this.#running) return Promise.resolve();
    return new Promise((resolve) => this.#onIdle.push(resolve));
  }

  /** Runs another task with the compiler after everything else. Edits are compiled after it. */
  async runAlone<T>(task: () => Promise<T>): Promise<T> {
    while (this.#running || this.#waiting) await this.finish();
    return new Promise((resolve, reject) => {
      void this.#run(() => task().then(resolve, reject), false);
    });
  }

  /**
   * Stops the countdown and the running compile, and forgets a remembered one, because another
   * file or project opens. The next compile starts as soon as the old one has ended.
   */
  cancel(): void {
    clearTimeout(this.#timer);
    clearTimeout(this.#patienceTimer);
    this.#waiting = false;
    this.#dirty = false;
    // Another document takes another time.
    this.#lastGoodMs = 0;
    this.#replaced = 0;
    this.#stop?.abort();
  }

  /**
   * How long a compile may go on while a newer text waits: until it counts as slow, or twice as
   * long as the last good one took. It doubles with every compile that was stopped, so a long
   * document gets its PDF in the end, also while the user goes on typing.
   */
  get #patience(): number {
    return Math.max(slowAfter(this.#limitMs), 2 * this.#lastGoodMs) * 2 ** this.#replaced;
  }

  /** Stops the running compile when it is out of patience and a newer text waits. */
  #watchPatience(): void {
    clearTimeout(this.#patienceTimer);
    if (!this.#dirty || !this.#stop || this.#stop.signal.aborted) return;
    const left = this.#clockStart + this.#patience - Date.now();
    if (left > 0) {
      this.#patienceTimer = setTimeout(() => this.#watchPatience(), left);
      return;
    }
    this.#replaced += 1;
    this.#stop.abort();
  }

  /**
   * Runs a compile or another task.
   *
   * @param isCompile False for a task that a newer text must not stop.
   */
  async #run(
    task: (signal: AbortSignal) => Promise<boolean | void>,
    isCompile = true,
  ): Promise<void> {
    this.#running = true;
    const stop = new AbortController();
    if (isCompile) this.#stop = stop;
    this.#clockStart = Date.now();
    try {
      if (isCompile) await this.#options.save();
      if (stop.signal.aborted) return;
      const started = Date.now();
      this.#clockStart = started;
      const isGood = await task(stop.signal);
      if (isCompile && !stop.signal.aborted) {
        this.#replaced = 0;
        if (isGood) this.#lastGoodMs = Date.now() - started;
      }
    } catch (error) {
      if (!stop.signal.aborted) this.#options.onError(error);
    } finally {
      clearTimeout(this.#patienceTimer);
      this.#stop = undefined;
      this.#running = false;
      if (this.#dirty) {
        // One more compile picks up all edits made in the meantime.
        this.#dirty = false;
        void this.#run((signal) => this.#options.compile(signal));
      } else {
        for (const resolve of this.#onIdle.splice(0)) resolve();
      }
    }
  }
}
