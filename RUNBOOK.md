# Operations Runbook (Cloudflare Free plan)

Single Durable Object `SiteDO` (binding `SITE`, SQLite) owns the application database;
media and backups live in the R2 bucket bound as `MEDIA` (`typecho-media`). Ops endpoints
under `/__ops/*` are disabled unless `ADMIN_RECOVERY_TOKEN` (>= 16 chars) is set and
always require `Authorization: Bearer <token>`.

## 1. Admin password recovery

Prerequisite: `ADMIN_RECOVERY_TOKEN` secret is configured
(`npx wrangler secret put ADMIN_RECOVERY_TOKEN`).

```bash
curl -sS -X POST "https://<site>/__ops/reset-admin" \
  -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"password":"a-new-long-password"}'
```

- Revokes all existing sessions (`sessionVersion` bump), clears login rate limits.
- Writes an `admin.password_reset` record to `audit_log` (`GET /__ops/audit`).
- Rotate the recovery token after use: `npx wrangler secret put ADMIN_RECOVERY_TOKEN`.

## 2. Backup and restore

Create + verify a backup (R2 object under `backups/YYYY/MM/DD/*.json`, checksummed):

```bash
SITE_URL=https://<site> ADMIN_RECOVERY_TOKEN=... node scripts/backup.mjs dump.sql
```

Manual endpoints:

```bash
# create backup in R2
curl -sS -X POST "https://<site>/__ops/backup" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN"
# list/inspect newest backup and download SQL
curl -sS "https://<site>/__ops/backup" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" > dump.sql
# restore from an R2 backup key (validates checksum before replacing rows)
curl -sS -X POST "https://<site>/__ops/restore" \
  -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" -H "Content-Type: application/json" \
  -d '{"key":"backups/2026/12/18/20261218T000000.json"}'
```

Restore is transactional and reloads in-memory options; backups with a newer schema
version than the running Worker are rejected with 409. After restoring, verify the
homepage/feed and the audit log (`GET /__ops/audit?limit=50`).

## 3. Cache invalidation

The Worker shell caches anonymous `GET` responses in `caches.default` (Cache API, not
Workers Cache). `/admin`, `/install`, `/action/`, `/__ops/`, `/feed` and comment
endpoints bypass the cache; any request with a `Cookie` header also bypasses it.
After content, comment, category, tag, theme or restore changes the DO records a
manifest, visible at:

```bash
curl -sS "https://<site>/__ops/cache-invalidation" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN"
```

Public HTML uses a short `max-age=60, s-maxage=60` TTL, so cross-PoP stale content is
bounded to one minute. To purge the current PoP immediately, send the listed URLs as
anonymous requests after the deploy, or wait for the TTL.

## 4. Rollback and schema compatibility

Schema migrations are append-only (`schema_version`, currently `v2` with `audit_log`).
A backup JSON stores `schemaVersion`; restoring a backup into an older Worker is
allowed only when its schema version is not newer than the Worker. Rollback steps:

1. Take a backup before deploying (`scripts/backup.mjs`).
2. Deploy the new Worker; observe errors/audit log.
3. If needed, `npx wrangler deploy` the previous version (Worker rollback) — new
   schema columns/tables are additive and ignored by old code.
4. Restore data only if a bad write occurred and you have a checksum-valid backup.

## 5. Scheduled backups (optional, Free plan)

Add a Cloudflare Cron Trigger to the Worker in `wrangler.jsonc` and call the ops
backup endpoint with the token, or run `scripts/backup.mjs` from any scheduler.
The DO itself never runs long background tasks; a single backup request reads the
small Typecho tables and performs one R2 `put`.

## 6. Monitoring and log hygiene

- Structured logs: `schema_migrated`, `SiteDO request failed`, `SiteDO fetch failed`,
  `Cache API put failed` (JSON via `console.error`/`console.log`). Logs never contain
  passwords, session tokens, cookies or recovery tokens.
- Audit trail: `GET /__ops/audit?limit=N` returns recent `audit_log` rows
  (`site.installed`, `admin.login`, `admin.login_failed`, `admin.password_reset`,
  `content.saved`, `comment.*`, `category.*`, `tag.*`, `theme.changed`,
  `upload.created|modified`, `backup.created|restored`).
- Synthetic probe: `GET /` should return 200 and `"欢迎使用 Typecho"` or the configured
  title; `GET /feed/` should return `application/rss+xml`.
