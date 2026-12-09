interface Entry {
  count: number;
  resetAt: number;
}

/**
 * Counts events per key in a fixed window. It lives in memory, so it is right for one server. With
 * several servers it would need a shared store such as the database.
 */
export class RateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  /** Records one event and returns how many have happened in the current window. */
  record(key: string, windowMs: number): number {
    const current = this.now();
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= current) {
      this.entries.set(key, { count: 1, resetAt: current + windowMs });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }

  /** How many events are in the current window, and how long until it ends. Counts nothing. */
  status(key: string): { count: number; retryAfterSeconds: number } {
    const current = this.now();
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= current) return { count: 0, retryAfterSeconds: 0 };
    return {
      count: entry.count,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - current) / 1000)),
    };
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  /** Forgets windows that have ended, so memory does not grow forever. */
  prune(): void {
    const current = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= current) this.entries.delete(key);
    }
  }
}
