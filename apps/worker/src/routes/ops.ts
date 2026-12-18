import { constantTimeEqual, hashPassword } from "@typecho-cloudflare/core";
import type { Context, Hono } from "hono";
import { getPasswordIterations } from "../auth/session";
import type { Env } from "../env";
import type { SiteContext } from "../site-context";
import { recordAudit } from "../db/database";
import { backupKey, backupToSql, createBackup, restoreBackup, verifyBackup, type BackupEnvelope } from "../ops/backup";

const encoder = new TextEncoder();

function tokenMatches(supplied: string, expected: string): boolean {
  return constantTimeEqual(encoder.encode(supplied), encoder.encode(expected));
}

/**
 * Operational admin password recovery. Disabled unless ADMIN_RECOVERY_TOKEN is
 * configured. Not part of the admin UI and never cached.
 *
 * POST /__ops/reset-admin
 * Authorization: Bearer <ADMIN_RECOVERY_TOKEN>
 * {"password": "new password at least 8 chars"}
 */
export function registerOpsRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.post("/__ops/reset-admin", async (c: Context<{ Bindings: Env }>) => {
    c.header("Cache-Control", "no-store");
    const expectedToken = c.env.ADMIN_RECOVERY_TOKEN;
    if (!expectedToken || expectedToken.length < 16) {
      return c.json({ ok: false, error: "not_found" }, 404);
    }

    const authorization = c.req.header("Authorization") ?? "";
    if (!tokenMatches(authorization, `Bearer ${expectedToken}`)) {
      return c.json({ ok: false, error: "unauthorized" }, 401);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "invalid_json" }, 400);
    }
    const password = (body as { password?: unknown } | null)?.password;
    if (typeof password !== "string" || password.length < 8 || password.length > 200) {
      return c.json({ ok: false, error: "invalid_password" }, 422);
    }

    const admin = site.users.findFirstAdmin();
    if (!admin) {
      return c.json({ ok: false, error: "not_installed" }, 409);
    }

    const passwordHash = await hashPassword(password, { iterations: getPasswordIterations(c.env) });
    const sessionVersion = site.users.updatePassword(admin.uid, passwordHash);
    site.db.run("DELETE FROM rate_limits");
    recordAudit(site.db, "admin.password_reset", "ops", { uid: admin.uid });
    return c.json({ ok: true, uid: admin.uid, sessionVersion });
  });

  /** Ops-only auth helper shared by the /__ops/* endpoints. */
  const authorize = (c: Context<{ Bindings: Env }>): Response | null => {
    const expected = c.env.ADMIN_RECOVERY_TOKEN;
    if (!expected || expected.length < 16) return c.json({ ok: false, error: "not_found" }, 404);
    const authorization = c.req.header("Authorization") ?? "";
    if (!tokenMatches(authorization, `Bearer ${expected}`)) return c.json({ ok: false, error: "unauthorized" }, 401);
    return null;
  };

  /**
   * Create a logical backup and store it in R2.
   * POST /__ops/backup  ->  {"key": "...", "checksum": "...", "tables": n, "rows": n}
   */
  app.post("/__ops/backup", async (c) => {
    c.header("Cache-Control", "no-store");
    const denied = authorize(c);
    if (denied) return denied;
    const envelope = await createBackup(site.db);
    const key = backupKey(new Date(envelope.createdAt));
    await c.env.MEDIA.put(key, JSON.stringify(envelope), {
      httpMetadata: { contentType: "application/json" },
    });
    recordAudit(site.db, "backup.created", "ops", { key, checksum: envelope.checksum });
    const rows = envelope.tables.reduce((sum, table) => sum + table.rows.length, 0);
    return c.json({ ok: true, key, checksum: envelope.checksum, schemaVersion: envelope.schemaVersion, tables: envelope.tables.length, rows });
  });

  /**
   * Download the latest (or named) backup as SQL.
   * GET /__ops/backup?key=backups/...  (defaults to the newest backup object)
   */
  app.get("/__ops/backup", async (c) => {
    c.header("Cache-Control", "no-store");
    const denied = authorize(c);
    if (denied) return denied;
    const requested = c.req.query("key") ?? "";
    let key = requested;
    if (!key) {
      const listed = await c.env.MEDIA.list({ prefix: "backups/", limit: 1000 });
      const newest = listed.objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())[0];
      if (!newest) return c.json({ ok: false, error: "no_backups" }, 404);
      key = newest.key;
    }
    const object = await c.env.MEDIA.get(key);
    if (!object) return c.json({ ok: false, error: "not_found" }, 404);
    const envelope = JSON.parse(await object.text()) as BackupEnvelope;
    if (!(await verifyBackup(envelope))) return c.json({ ok: false, error: "checksum_mismatch" }, 422);
    c.header("Content-Type", "text/plain; charset=UTF-8");
    c.header("Content-Disposition", `attachment; filename="${key.split("/").pop()?.replace(/\.json$/, ".sql") ?? "backup.sql"}"`);
    return c.body(backupToSql(envelope));
  });

  /**
   * Restore the database from a backup object in R2 (or an uploaded envelope).
   * POST /__ops/restore  {"key": "backups/..."} | {"envelope": {...}}
   */
  app.post("/__ops/restore", async (c) => {
    c.header("Cache-Control", "no-store");
    const denied = authorize(c);
    if (denied) return denied;
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "invalid_json" }, 400);
    }
    const payload = (body ?? {}) as { key?: unknown; envelope?: unknown };
    let envelope: BackupEnvelope;
    if (typeof payload.key === "string" && payload.key) {
      const object = await c.env.MEDIA.get(payload.key);
      if (!object) return c.json({ ok: false, error: "not_found" }, 404);
      envelope = JSON.parse(await object.text()) as BackupEnvelope;
    } else if (payload.envelope && typeof payload.envelope === "object") {
      envelope = payload.envelope as BackupEnvelope;
    } else {
      return c.json({ ok: false, error: "missing_backup" }, 400);
    }
    if (envelope.format !== "typecho-cloudflare-backup" || !(await verifyBackup(envelope))) {
      return c.json({ ok: false, error: "invalid_backup" }, 422);
    }
    if (envelope.schemaVersion > 2) {
      return c.json({ ok: false, error: "schema_too_new", schemaVersion: envelope.schemaVersion }, 409);
    }
    const result = restoreBackup(site.db, envelope);
    site.options.load();
    site.cache.invalidate(site.options.getString("siteUrl", ""), ["/", "/feed/"], "restore");
    recordAudit(site.db, "backup.restored", "ops", { key: payload.key ?? null, ...result });
    return c.json({ ok: true, ...result });
  });

  /** Peek at / drain the pending Cache API invalidation manifest. */
  app.get("/__ops/cache-invalidation", (c) => {
    c.header("Cache-Control", "no-store");
    const denied = authorize(c);
    if (denied) return denied;
    return c.json({ ok: true, ...site.cache.peek() });
  });

  /** Record of recent audit entries (bounded). */
  app.get("/__ops/audit", (c) => {
    c.header("Cache-Control", "no-store");
    const denied = authorize(c);
    if (denied) return denied;
    const limit = Math.min(200, Math.max(1, Number.parseInt(c.req.query("limit") ?? "50", 10) || 50));
    const rows = site.db.all<{ id: number; created: number; event: string; actor: string | null; detail: string | null }>(
      "SELECT id, created, event, actor, detail FROM audit_log ORDER BY id DESC LIMIT ?",
      limit,
    );
    return c.json({ ok: true, entries: rows });
  });
}
