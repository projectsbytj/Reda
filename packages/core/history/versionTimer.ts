/**
 * Decides when Reda saves a version by itself: ten minutes after the first change since the
 * last one, and when the project is closed. Without changes, nothing is saved.
 */

/** Time between automatic versions while someone is working. */
const INTERVAL_MS = 10 * 60_000;

/** The countdown of one project. */
export class VersionTimer {
  readonly #record: () => Promise<void>;
  readonly #intervalMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** @param record Saves a version. It must handle its own errors. */
  constructor(record: () => Promise<void>, intervalMs = INTERVAL_MS) {
    this.#record = record;
    this.#intervalMs = intervalMs;
  }

  /** Call after every change to a file. Starts the countdown, unless it already runs. */
  onChange(): void {
    this.#timer ??= setTimeout(() => void this.finish(), this.#intervalMs);
  }

  /** Saves a version now if something has changed. */
  async finish(): Promise<void> {
    if (this.#timer === undefined) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    await this.#record();
  }
}
