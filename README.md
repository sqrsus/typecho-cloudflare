# Typecho on Cloudflare (Free plan port)

A Cloudflare Workers port of [Typecho](https://typecho.org) `1.3.1-rc`, designed to run entirely within the Cloudflare **Free** plan:

- Workers + Static Assets (no Workers Paid, no Workers Cache)
- One SQLite-backed Durable Object (`SiteDO`, binding `SITE`) as the application and database
- R2 free tier for uploads and future backups
- No KV, D1, Queues, or Workers Paid features

> **Status: Phase 7 polish slice.** Install → login → write posts/pages → bundled themes
> (`default`, `classic-22`) → comments → R2 uploads → Feed (RSS + Atom variants) → Admin
> dashboard with live statistics, write/manage (including draft workflow), profile,
> categories/tags, comments moderation, themes and options screens are implemented and tested,
> together with logical backups to R2, restore, audit logging, cache invalidation manifests,
> hook listener bridge, render/content filter hook dispatch and security headers.

## What works now

- **Fresh install** (`/install`): one-time, CSRF-protected setup of the single administrator,
  default category, welcome post, about page, welcome comment, and default options.
  Once installed, the install route is permanently locked.
- **Admin authentication**: `/admin/login.php`, `POST /action/login`, `/admin/logout.php`.
  - PBKDF2-HMAC-SHA256 password hashing (`pbkdf2_sha256$<iterations>$<salt>$<hash>`)
  - Signed HttpOnly `SameSite=Lax` session cookies
  - Login rate limiting before KDF work
  - CSRF tokens bound to a seed cookie for unauthenticated forms
  - Optional open-redirect-safe `referer` handling
- **Bundled themes**: `default` and `classic-22` with switching via Admin → 外观
  (`/admin/themes.php`, `GET /action/themes-edit?change=...`). Public routes: index,
  `/archives/:cid/`, `/:slug.html`, `/category/:slug/`, `/tag/:slug/`, `/author/:uid/`,
  `/search/:keywords/`, date archives, `/attachment/:cid/`, password-protected post form,
  threaded comments and prev/next links. Original DOM, classes and stylesheet links are
  preserved.
- **Admin UI**: dashboard, write/manage posts & pages, media list, comments moderation
  (`/action/comments-edit`), categories (`/admin/manage-categories.php`,
  `/admin/category.php`, `/action/metas-category-edit`), tags (`/admin/manage-tags.php`,
  `/action/metas-tag-edit`), profile with password change (`/admin/profile.php`,
  `/action/users-profile`), themes and theme options (`/admin/options-theme.php`),
  general/discussion/reading/permalink options (`/admin/options-*.php`,
  `/action/options-*`), plus read-only placeholder pages (plugins, backup, upgrade,
  theme-editor, users, register) keeping the original admin menu/CSS and CSRF checks.
- **Comments**: `POST /archives/:cid/comment` with validation, interval and whitelist/moderation
  rules, remembered cookies and threaded rendering; comment counts are kept in sync.
- **Uploads**: `POST /action/upload` stores files in R2 under `usr/uploads/YYYY/MM/`,
  validates extension/size and returns the original-compatible JSON response. Media is served
  through `MEDIA_PUBLIC_URL`.
- **Feed**: `/feed/`, `/feed/comments/`, per-category/tag/author/search `/feed/`, and
  `/feed/atom/` variants produce RSS 2.0 / Atom XML with cache headers.
- **Dashboard** (`/admin/`): live counts for posts, drafts, pages, comments, pending
  comments, categories, tags, attachments, plus recent posts/comments lists.
- **Drafts**: "保存草稿" stores status `draft` (hidden from the public site), manageable via
  `/admin/manage-posts.php?status=draft` and publishable later from the editor.
- **Hook dispatch**: `content.render.before/after` filters wrap Markdown rendering and
  `render.before/after` wrap archive/single HTML; `content.saved` drives cache invalidation.
- **Durable Object SQLite schema** with forward-only migrations (`schema_version`) and
  repositories for options, users, contents, metas, comments, fields and rate limits.
- **Hook extension points** (`packages/ext`): typed `HookRegistry` only; no plugin loader,
  admin UI, or persisted plugin state.
- **Worker shell**: static assets are served by Workers Static Assets; anonymous
  cookie-less `GET` responses with public cache headers are cached via the Cache API;
  private/admin requests bypass the cache.
- **Ops password recovery** (disabled unless `ADMIN_RECOVERY_TOKEN` is configured).
- **Backup/restore/audit/cache invalidation** (token-protected `/__ops/*`):
  `POST /__ops/backup` (checksummed JSON backup written to R2 `backups/`), `GET /__ops/backup`
  (download latest or named backup as SQL), `POST /__ops/restore` (transactional restore
  from R2 key or envelope, checksum validated), `GET /__ops/audit` (recent `audit_log`
  entries), `GET /__ops/cache-invalidation` (pending Cache API purge manifest).
  Schema migration `v2` adds `audit_log`. See `RUNBOOK.md` and `scripts/backup.mjs`.
- **Security headers** added by the Worker shell: `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy`, `Permissions-Policy`, and HSTS on HTTPS responses.

## Explicitly out of scope

- Migration/import of existing Typecho data, legacy password hash compatibility,
  PHP serialization, upgrade flow, admin backup/restore
- Multi-user management, registration, roles/permissions matrix (single administrator only;
  multi-user pages will be read-only placeholders preserving the original layout)
- Plugins (only `HookRegistry` extension points are reserved)
- Comment email notifications / SMTP (no email code path)
- XML-RPC, theme code editor, Workers Paid, KV, D1, Queues, Workers Cache

## Repository layout

```
apps/worker/           Cloudflare Worker (src/index.ts) + SiteDO + Hono app + templates
  public/              Static admin/theme assets served by Workers Static Assets
  test/                Vitest tests running in the Workers runtime
packages/core/         PBKDF2 passwords, signed sessions/CSRF, HTML escaping
packages/ext/          Reserved HookRegistry extension points
scripts/check-no-eval.mjs  Fails if runtime eval/new Function appears in shipped code
```

## Prerequisites

- Node.js **>= 22.19** (tested with Node 26.13.1; npm 11)
- Wrangler is installed locally via devDependencies
- A Cloudflare account on the Free plan with a custom domain on Cloudflare
- An R2 bucket for uploads, e.g. `typecho-media`, optionally exposed via a custom domain
  such as `media.<your-domain>` (`MEDIA_PUBLIC_URL`)

## Local development

```bash
npm install
cp apps/worker/.dev.vars.example apps/worker/.dev.vars
# edit apps/worker/.dev.vars and set a long random SESSION_SECRET
npm run dev
```

Then open:

- `http://localhost:8787/install` to create the administrator
- `http://localhost:8787/admin/login.php` to log in

The R2 bucket `typecho-media` is referenced in `wrangler.jsonc`. For local development
Wrangler uses local R2 emulation; create the remote bucket before deploying:

```bash
cd apps/worker
npx wrangler r2 bucket create typecho-media
```

## Tests and checks

```bash
npm run check        # typecheck + no-eval scan + Vitest (Workers runtime)
npm test             # Vitest only
npm run typecheck
npm run check:no-eval
npm run deploy       # wrangler deploy in apps/worker
SITE_URL=https://<site> ADMIN_RECOVERY_TOKEN=... node scripts/backup.mjs  # backup trigger
```

Dry-run bundle check:

```bash
cd apps/worker
npx wrangler deploy --dry-run --outdir /tmp/typecho-worker-dry
```

### Test runtime dependency note

The plan originally selected `@cloudflare/vitest-pool-workers@0.23.0`. That package is
deprecated/renamed and pins an August 2026 `workerd` binary, which rejects the project's
`compatibility_date: "2026-12-16"`. The repo therefore uses its maintained successor
`@cloudflare/vitest-plugin@1.13.0`, which ships the matching `miniflare@5.20261216.0` /
`workerd@1.20261216.1` runtime. Config API: `cloudflareTest()` Vite plugin in
`apps/worker/vitest.config.ts`. Vitest remains `4.1.12`.

## Deployment

```bash
cd apps/worker
npx wrangler secret put SESSION_SECRET          # long random value (required)
npx wrangler secret put ADMIN_RECOVERY_TOKEN    # optional, enables ops reset endpoint
npx wrangler r2 bucket create typecho-media     # once
npm run deploy
```

Set `SITE_URL` (e.g. `https://example.com`) and optionally `MEDIA_PUBLIC_URL`
(e.g. `https://media.example.com`) in `wrangler.jsonc` `vars` for canonical URLs and R2
media links. Configure the R2 bucket custom domain in the Cloudflare dashboard if using
`MEDIA_PUBLIC_URL`.

Do **not** enable Workers Cache for this Worker; only the Cache API is used.

## Operational admin password reset

When `ADMIN_RECOVERY_TOKEN` is set to a long random value, the SiteDO exposes:

```
POST /__ops/reset-admin
Authorization: Bearer <ADMIN_RECOVERY_TOKEN>
Content-Type: application/json

{"password": "new password at least 8 chars"}
```

This increments the stored `sessionVersion` (revoking all existing sessions), clears login
rate limits, and is never cached. Rotate the token after use. Without the secret the
endpoint returns 404.

## Security and modification notes

- `apps/worker/public/admin/js/timepicker.js` was patched to remove a runtime `eval()` used
  for `time:*` inline attributes; it now parses values with `JSON.parse` and falls back to
  the raw string. See `NOTICE.md`.
- PBKDF2-HMAC-SHA256 is capped at **100000 iterations** (`DEFAULT_PBKDF2_ITERATIONS` and
  `PBKDF2_ITERATIONS` variable) because Cloudflare Workers' production WebCrypto rejects
  iteration counts above 100000.
- `npm run check:no-eval` scans `apps/worker/src`, `apps/worker/public`,
  `packages/core/src`, and `packages/ext/src` for `eval`, `new Function`, and `Function(`.

## License

Derived from Typecho (GPL-2.0). See `LICENSE.txt` and `NOTICE.md`.
