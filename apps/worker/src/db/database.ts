export interface RunStats {
  rowsRead: number;
  rowsWritten: number;
}

/**
 * Thin synchronous wrapper around the Durable Object's SQLite storage.
 * All queries are parameterised; callers never interpolate user input.
 */
export class Database {
  constructor(readonly storage: DurableObjectStorage) {}

  all<T>(query: string, ...bindings: SqlStorageValue[]): T[] {
    return this.storage.sql.exec<T & Record<string, SqlStorageValue>>(query, ...bindings).toArray() as unknown as T[];
  }

  one<T>(query: string, ...bindings: SqlStorageValue[]): T | undefined {
    const rows = this.storage.sql.exec<T & Record<string, SqlStorageValue>>(query, ...bindings).toArray();
    return rows.length > 0 ? (rows[0] as unknown as T) : undefined;
  }

  run(query: string, ...bindings: SqlStorageValue[]): RunStats {
    const cursor = this.storage.sql.exec(query, ...bindings);
    cursor.toArray();
    return { rowsRead: cursor.rowsRead, rowsWritten: cursor.rowsWritten };
  }

  transactionSync<T>(callback: () => T): T {
    return this.storage.transactionSync(callback);
  }
}

/**
 * Split a list into chunks for `IN (?, ?, ...)` clauses. DO SQLite accepts at
 * most 100 bound parameters per statement, so callers should leave headroom.
 */
export function chunk<T>(values: readonly T[], size = 80): T[][] {
  if (size <= 0 || size > 100) {
    throw new RangeError("chunk size must be between 1 and 100");
  }
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) {
    chunks.push(values.slice(i, i + size));
  }
  return chunks;
}

export interface AuditEntry {
  created: number;
  event: string;
  actor: string | null;
  detail: string | null;
}

export function recordAudit(
  db: Database,
  event: string,
  actor: string | null,
  detail: unknown = null,
): void {
  try {
    db.run(
      "INSERT INTO audit_log (created, event, actor, detail) VALUES (?, ?, ?, ?)",
      Math.floor(Date.now() / 1000),
      event,
      actor,
      detail === null || detail === undefined ? null : JSON.stringify(detail),
    );
  } catch {
    // Audit logging must never break the primary operation.
  }
}
