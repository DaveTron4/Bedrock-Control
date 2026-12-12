export type IdleAction =
  { type: 'none' } | { type: 'warn'; minutesLeft: number } | { type: 'stop'; idleMinutes: number };

export interface IdleTimerOptions {
  timeoutMinutes: number;
  /** Send a Discord/in-game warning this many minutes before stopping. */
  warnBeforeMinutes: number;
}

/**
 * Decides when an empty server should shut down. Pure and clock-free (the
 * caller passes `nowMs`) so it is trivial to test.
 *
 * Lives in agent memory, so a new boot always starts a fresh timer — this
 * avoids the original class project's bug where a stale "idle since" tag from a previous
 * session stopped the server right after /start.
 */
export class IdleTimer {
  private idleSinceMs: number | null = null;
  private warned = false;

  constructor(private readonly options: IdleTimerOptions) {
    if (options.warnBeforeMinutes >= options.timeoutMinutes) {
      throw new Error('warnBeforeMinutes must be less than timeoutMinutes');
    }
  }

  /**
   * Record one player-count observation.
   * Pass `null` when the count is unknown (RCON down or unparseable output):
   * the timer neither starts nor advances to a stop on unknown data.
   */
  observe(playerCount: number | null, nowMs: number): IdleAction {
    if (playerCount === null) return { type: 'none' };

    if (playerCount > 0) {
      this.reset();
      return { type: 'none' };
    }

    if (this.idleSinceMs === null) {
      this.idleSinceMs = nowMs;
      return { type: 'none' };
    }

    const idleMinutes = (nowMs - this.idleSinceMs) / 60_000;
    if (idleMinutes >= this.options.timeoutMinutes) {
      return { type: 'stop', idleMinutes: Math.floor(idleMinutes) };
    }

    const minutesLeft = this.options.timeoutMinutes - idleMinutes;
    if (!this.warned && minutesLeft <= this.options.warnBeforeMinutes) {
      this.warned = true;
      return { type: 'warn', minutesLeft: Math.ceil(minutesLeft) };
    }
    return { type: 'none' };
  }

  get timeoutMinutes(): number {
    return this.options.timeoutMinutes;
  }

  reset(): void {
    this.idleSinceMs = null;
    this.warned = false;
  }
}
