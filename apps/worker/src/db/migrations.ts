import type { Database, RunStats } from "./database";

/**
 * Append-only schema migrations for the SiteDO's embedded SQLite.
 * Rules: forward only, additive where possible, backwards compatible with the
 * previous Worker version during deferred Durable Object updates.
 */
export interface Migration {
  version: number;
  name: string;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    statements: [
      `CREATE TABLE typecho_users (
        uid INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        password TEXT NOT NULL,
        mail TEXT NOT NULL,
        url TEXT NOT NULL DEFAULT '',
        screenName TEXT NOT NULL DEFAULT '',
        created INTEGER NOT NULL DEFAULT 0,
        activated INTEGER NOT NULL DEFAULT 0,
        logged INTEGER NOT NULL DEFAULT 0,
        "group" TEXT NOT NULL DEFAULT 'administrator',
        authCode TEXT NOT NULL DEFAULT '',
        sessionVersion INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE UNIQUE INDEX typecho_users_name ON typecho_users (name)`,
      `CREATE UNIQUE INDEX typecho_users_mail ON typecho_users (mail)`,

      `CREATE TABLE typecho_contents (
        cid INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL DEFAULT '',
        slug TEXT NOT NULL,
        created INTEGER NOT NULL DEFAULT 0,
        modified INTEGER NOT NULL DEFAULT 0,
        text TEXT NOT NULL DEFAULT '',
        rendered TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT '',
        "order" INTEGER NOT NULL DEFAULT 0,
        authorId INTEGER NOT NULL DEFAULT 1,
        template TEXT DEFAULT NULL,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'publish',
        password TEXT DEFAULT NULL,
        commentsNum INTEGER NOT NULL DEFAULT 0,
        allowComment TEXT NOT NULL DEFAULT '1',
        allowPing TEXT NOT NULL DEFAULT '1',
        allowFeed TEXT NOT NULL DEFAULT '1',
        parent INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE UNIQUE INDEX typecho_contents_slug ON typecho_contents (slug)`,
      `CREATE INDEX typecho_contents_type_status_created ON typecho_contents (type, status, created)`,
      `CREATE INDEX typecho_contents_author ON typecho_contents (authorId)`,
      `CREATE INDEX typecho_contents_parent ON typecho_contents (type, parent, "order")`,

      `CREATE TABLE typecho_fields (
        cid INTEGER NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'str',
        str_value TEXT,
        int_value INTEGER NOT NULL DEFAULT 0,
        float_value REAL NOT NULL DEFAULT 0
      )`,
      `CREATE UNIQUE INDEX typecho_fields_cid_name ON typecho_fields (cid, name)`,

      `CREATE TABLE typecho_metas (
        mid INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        type TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        count INTEGER NOT NULL DEFAULT 0,
        "order" INTEGER NOT NULL DEFAULT 0,
        parent INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE UNIQUE INDEX typecho_metas_type_slug ON typecho_metas (type, slug)`,

      `CREATE TABLE typecho_relationships (
        cid INTEGER NOT NULL,
        mid INTEGER NOT NULL
      )`,
      `CREATE UNIQUE INDEX typecho_relationships_cid_mid ON typecho_relationships (cid, mid)`,
      `CREATE INDEX typecho_relationships_mid ON typecho_relationships (mid)`,

      `CREATE TABLE typecho_comments (
        coid INTEGER PRIMARY KEY AUTOINCREMENT,
        cid INTEGER NOT NULL,
        created INTEGER NOT NULL DEFAULT 0,
        author TEXT DEFAULT NULL,
        authorId INTEGER NOT NULL DEFAULT 0,
        ownerId INTEGER NOT NULL DEFAULT 0,
        mail TEXT DEFAULT NULL,
        url TEXT DEFAULT NULL,
        ip TEXT DEFAULT NULL,
        agent TEXT DEFAULT NULL,
        text TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT 'comment',
        status TEXT NOT NULL DEFAULT 'approved',
        parent INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX typecho_comments_cid_status_created ON typecho_comments (cid, status, created)`,
      `CREATE INDEX typecho_comments_parent ON typecho_comments (parent)`,

      `CREATE TABLE typecho_options (
        name TEXT NOT NULL,
        user INTEGER NOT NULL DEFAULT 0,
        value TEXT
      )`,
      `CREATE UNIQUE INDEX typecho_options_name_user ON typecho_options (name, user)`,

      `CREATE TABLE rate_limits (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0,
        resetAt INTEGER NOT NULL DEFAULT 0
      )`,

      `CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created INTEGER NOT NULL DEFAULT 0,
        event TEXT NOT NULL,
        actor TEXT,
        detail TEXT
      )`,
      `CREATE INDEX audit_log_created ON audit_log (created)`,
    ],
  },
  {
    version: 2,
    name: "audit_log",
    statements: [
      `CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created INTEGER NOT NULL DEFAULT 0,
        event TEXT NOT NULL,
        actor TEXT,
        detail TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log (created)`,
    ],
  },
];

export interface MigrationResult {
  from: number;
  to: number;
  applied: number[];
}

export function getSchemaVersion(storage: DurableObjectStorage): number {
  const row = storage.sql
    .exec<{ version: number | null }>("SELECT MAX(version) AS version FROM schema_version")
    .one();
  return row.version ?? 0;
}

export function applyMigrations(storage: DurableObjectStorage): MigrationResult {
  storage.sql.exec(
    `CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )`,
  );

  const from = getSchemaVersion(storage);
  const applied: number[] = [];
  const nowSeconds = Math.floor(Date.now() / 1000);

  for (const migration of MIGRATIONS) {
    if (migration.version <= from) {
      continue;
    }
    storage.transactionSync(() => {
      for (const statement of migration.statements) {
        storage.sql.exec(statement);
      }
      storage.sql.exec(
        "INSERT INTO schema_version (version, applied_at) VALUES (?, ?)",
        migration.version,
        nowSeconds,
      );
    });
    applied.push(migration.version);
  }

  return { from, to: MIGRATIONS[MIGRATIONS.length - 1]?.version ?? from, applied };
}

export function migrate(db: Database): MigrationResult {
  return applyMigrations(db.storage);
}

export type { RunStats };
