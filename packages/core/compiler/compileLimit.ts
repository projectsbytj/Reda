/**
 * How long a compile may take.
 *
 * Some mistakes, such as a command that uses itself, make LaTeX run forever. The time counts
 * from the last download: the first use of a package can take minutes on a slow connection,
 * which says nothing about the document. A compile that never ends downloads nothing new, so it
 * cannot restart the clock forever.
 */

/** Used unless the user chooses another limit. */
export const DEFAULT_COMPILE_LIMIT_MS = 2 * 60_000;
/** Shorter ones cannot be chosen in Reda, only written in the settings file. */
const MIN_LIMIT_MS = 1000;
const MAX_LIMIT_MS = 60 * 60_000;
/** After this time, Reda says that it still compiles and offers to stop. */
const SLOW_AFTER_MS = 20_000;

/** Checks a limit from a file or the interface; anything invalid becomes the default. */
export function readCompileLimit(value: unknown): number {
  const isValid = typeof value === 'number' && value >= MIN_LIMIT_MS && value <= MAX_LIMIT_MS;
  return isValid ? value : DEFAULT_COMPILE_LIMIT_MS;
}

/** Returns when a compile counts as slow. With a very short limit, that is earlier. */
export function slowAfter(limitMs: number): number {
  return Math.min(SLOW_AFTER_MS, limitMs / 6);
}

/** Writes a limit as text, such as "2 minutes". */
export function describeLimit(limitMs: number): string {
  const isMinutes = limitMs >= 60_000;
  const count = Math.round((limitMs / (isMinutes ? 60_000 : 1000)) * 10) / 10;
  return `${count} ${isMinutes ? 'minute' : 'second'}${count === 1 ? '' : 's'}`;
}

/** Measures one compile. */
export class CompileClock {
  readonly #limitMs: number;
  readonly #onSlow: () => void;
  readonly #onLimit: () => void;
  #timers: ReturnType<typeof setTimeout>[] = [];

  /** Starts the clock. */
  constructor(limitMs: number, onSlow: () => void, onLimit: () => void) {
    this.#limitMs = limitMs;
    this.#onSlow = onSlow;
    this.#onLimit = onLimit;
    this.restart();
  }

  /** Starts from zero again, because something was downloaded. */
  restart(): void {
    this.stop();
    this.#timers = [
      setTimeout(this.#onSlow, slowAfter(this.#limitMs)),
      setTimeout(this.#onLimit, this.#limitMs),
    ];
  }

  /** Ends the clock. */
  stop(): void {
    for (const timer of this.#timers) clearTimeout(timer);
  }
}
