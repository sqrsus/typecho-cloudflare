import type { Database } from "./database";

export interface RateLimitState {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window counters stored in SQLite so login throttling survives DO
 * restarts. Callers must check the limit BEFORE doing PBKDF2 work.
 */
export class RateLimitRepository {
  constructor(private readonly db: Database) {}

  get(key: string, now: number): RateLimitState {
    const row = this.db.one<RateLimitState>("SELECT count, resetAt FROM rate_limits WHERE key = ?", key);
    if (!row || row.resetAt <= now) {
      return { count: 0, resetAt: 0 };
    }
    return row;
  }

  recordFailure(key: string, now: number, windowSeconds: number): RateLimitState {
    const existing = this.get(key, now);
    const next: RateLimitState =
      existing.resetAt > now
        ? { count: existing.count + 1, resetAt: existing.resetAt }
        : { count: 1, resetAt: now + windowSeconds };
    this.db.run(
      `INSERT INTO rate_limits (key, count, resetAt) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET count = excluded.count, resetAt = excluded.resetAt`,
      key,
      next.count,
      next.resetAt,
    );
    return next;
  }

  clear(key: string): void {
    this.db.run("DELETE FROM rate_limits WHERE key = ?", key);
  }
}
