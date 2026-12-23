/**
 * Decides when to compile while the user types.
 *
 * - Every keystroke restarts a countdown.
 * - When it ends, save and compile, unless a compile is running: then only remember it.
 * - When a compile finishes and something was remembered, compile once more.
 *
 * So there is never more than one compile at a time, and compiles cannot pile up.
 */

/** Countdown after the last keystroke, unless the user chose another time. */
export const DEFAULT_COMPILE_DELAY_MS = 3000;

/** What the scheduler needs from the app. */
export interface AutoCompileOptions {
  delayMs?: number;
  /** Saves the open file, so the compiler reads the same text that Git and Claude see. */
  save: () => Promise<void>;
  /** Compiles and shows the result. */
  compile: () => Promise<void>;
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

  constructor(options: AutoCompileOptions) {
    this.#options = options;
    this.#delayMs = options.delayMs ?? DEFAULT_COMPILE_DELAY_MS;
  }

  /** Changes the countdown; it applies from the next keystroke. */
  setDelay(delayMs: number): void {
    this.#delayMs = delayMs;
  }

  /** Call on every edit: restarts the countdown. */
  onEdit(): void {
    clearTimeout(this.#timer);
    this.#waiting = true;
    this.#timer = setTimeout(() => this.compileNow(), this.#delayMs);
  }

  /** Compiles without waiting, or right after the compile that is running now. */
  compileNow(): void {
    clearTimeout(this.#timer);
    this.#waiting = false;
    if (this.#running) {
      this.#dirty = true;
      return;
    }
    void this.#run();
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

  /** Stops the countdown and forgets a remembered compile, e.g. when the project closes. */
  cancel(): void {
    clearTimeout(this.#timer);
    this.#waiting = false;
    this.#dirty = false;
  }

  async #run(): Promise<void> {
    this.#running = true;
    try {
      await this.#options.save();
      await this.#options.compile();
    } catch (error) {
      this.#options.onError(error);
    } finally {
      this.#running = false;
      if (this.#dirty) {
        // One more compile picks up all edits made in the meantime.
        this.#dirty = false;
        void this.#run();
      } else {
        for (const resolve of this.#onIdle.splice(0)) resolve();
      }
    }
  }
}
