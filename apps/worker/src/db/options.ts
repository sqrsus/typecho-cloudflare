import type { RunStats } from "./database";
import type { Database } from "./database";

const SYSTEM_OPTIONS_NAME = "site";
const SYSTEM_OPTIONS_USER = 0;

/**
 * Site options are loaded once per DO instance (one row) and written back as a
 * single JSON document. Templates read them synchronously from memory, avoiding
 * ~35 option-row reads on every cache miss.
 */
export class OptionsRepository {
  private values: Record<string, unknown>;

  constructor(
    private readonly db: Database,
    private readonly defaults: Record<string, unknown>,
  ) {
    this.values = { ...defaults };
  }

  load(): this {
    const row = this.db.one<{ value: string }>(
      "SELECT value FROM typecho_options WHERE name = ? AND user = ?",
      SYSTEM_OPTIONS_NAME,
      SYSTEM_OPTIONS_USER,
    );
    if (row?.value) {
      try {
        const parsed: unknown = JSON.parse(row.value);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          this.values = { ...this.defaults, ...(parsed as Record<string, unknown>) };
        }
      } catch {
        // A corrupt row must not crash the whole site; keep defaults and let install/ops repair it.
        this.values = { ...this.defaults };
      }
    } else {
      this.values = { ...this.defaults };
    }
    return this;
  }

  get<T = unknown>(key: string): T | undefined {
    return this.values[key] as T | undefined;
  }

  getString(key: string, fallback = ""): string {
    const value = this.values[key];
    return typeof value === "string" ? value : fallback;
  }

  getNumber(key: string, fallback = 0): number {
    const value = this.values[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return fallback;
  }

  getBoolean(key: string, fallback = false): boolean {
    const value = this.values[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    return fallback;
  }

  all(): Record<string, unknown> {
    return { ...this.values };
  }

  setMany(patch: Record<string, unknown>): void {
    this.values = { ...this.values, ...patch };
  }

  save(): RunStats {
    return this.db.run(
      `INSERT INTO typecho_options (name, user, value) VALUES (?, ?, ?)
       ON CONFLICT(name, user) DO UPDATE SET value = excluded.value`,
      SYSTEM_OPTIONS_NAME,
      SYSTEM_OPTIONS_USER,
      JSON.stringify(this.values),
    );
  }
}
