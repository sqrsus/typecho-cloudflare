import type { Database } from "../db/database";

/**
 * Logical SQL backup for the SiteDO SQLite database.
 *
 * The backup is a JSON document containing every application table (rows) plus
 * schema metadata, written to R2 under `backups/YYYY/MM/DD/<timestamp>.json`
 * together with a SHA-256 checksum recorded in the JSON envelope. Backups are
 * produced by the DO on demand through the ops endpoints and are also usable
 * from the `scripts/backup.mjs` helper.
 */

export interface BackupTable {
  name: string;
  columns: string[];
  rows: Array<Record<string, SqlStorageValue>>;
}

export interface BackupEnvelope {
  format: "typecho-cloudflare-backup";
  version: 1;
  schemaVersion: number;
  createdAt: string;
  tables: BackupTable[];
  checksum: string;
}

const TABLE_PREFIX = "typecho_";

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function escapeCsv(value: SqlStorageValue): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function getSchemaVersion(db: Database): number {
  const row = db.one<{ version: number | null }>("SELECT MAX(version) AS version FROM schema_version");
  return row?.version ?? 0;
}

export function listApplicationTables(db: Database): string[] {
  return db
    .all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
      `${TABLE_PREFIX}%`,
    )
    .map((row) => row.name);
}

export function collectTables(db: Database): BackupTable[] {
  const tables: BackupTable[] = [];
  for (const name of listApplicationTables(db)) {
    const info = db.all<{ name: string }>(`PRAGMA table_info(${quoteIdent(name)})`);
    const columns = info.map((column) => column.name);
    const rows = db.all<Record<string, SqlStorageValue>>(`SELECT ${columns.map(quoteIdent).join(", ")} FROM ${quoteIdent(name)}`);
    tables.push({ name, columns, rows });
  }
  return tables;
}

export async function computeChecksum(tables: BackupTable[], schemaVersion: number): Promise<string> {
  const payload = JSON.stringify({ schemaVersion, tables });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createBackup(db: Database): Promise<BackupEnvelope> {
  const tables = collectTables(db);
  const schemaVersion = getSchemaVersion(db);
  const checksum = await computeChecksum(tables, schemaVersion);
  return {
    format: "typecho-cloudflare-backup",
    version: 1,
    schemaVersion,
    createdAt: new Date().toISOString(),
    tables,
    checksum,
  };
}

/** Produce a portable SQL dump (one INSERT per row) for manual inspection/restore. */
export function backupToSql(envelope: BackupEnvelope): string {
  const lines: string[] = [`-- typecho-cloudflare backup ${envelope.createdAt}`];
  for (const table of envelope.tables) {
    for (const row of table.rows) {
      const columns = table.columns.map(quoteIdent).join(", ");
      const values = table.columns
        .map((column) => {
          const value = row[column] ?? null;
          if (value === null) return "NULL";
          if (typeof value === "number") return String(value);
          return `'${String(value).replace(/'/g, "''")}'`;
        })
        .join(", ");
      lines.push(`INSERT INTO ${quoteIdent(table.name)} (${columns}) VALUES (${values});`);
    }
  }
  return lines.join("\n") + "\n";
}

export function backupToCsv(table: BackupTable): string {
  const lines = [table.columns.map(escapeCsv).join(",")];
  for (const row of table.rows) {
    lines.push(table.columns.map((column) => escapeCsv(row[column] ?? null)).join(","));
  }
  return lines.join("\n") + "\n";
}

export async function verifyBackup(envelope: BackupEnvelope): Promise<boolean> {
  const checksum = await computeChecksum(envelope.tables, envelope.schemaVersion);
  return checksum === envelope.checksum;
}

/** Replace all application tables' contents with the backup rows inside one transaction. */
export function restoreBackup(db: Database, envelope: BackupEnvelope): { tables: number; rows: number } {
  let rows = 0;
  db.transactionSync(() => {
    for (const table of envelope.tables) {
      db.run(`DELETE FROM ${quoteIdent(table.name)}`);
      for (const row of table.rows) {
        const columns = table.columns.map(quoteIdent).join(", ");
        const placeholders = table.columns.map(() => "?").join(", ");
        const values = table.columns.map((column) => (row[column] ?? null) as SqlStorageValue);
        db.run(`INSERT INTO ${quoteIdent(table.name)} (${columns}) VALUES (${placeholders})`, ...values);
        rows += 1;
      }
    }
  });
  return { tables: envelope.tables.length, rows };
}

export function backupKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const ts = date.toISOString().replace(/[-:.]/g, "").slice(0, 15);
  return `backups/${y}/${m}/${d}/${ts}.json`;
}

