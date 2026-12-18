# NOTICE

This repository is a derivative work of Typecho `1.3.1-rc` (https://typecho.org),
licensed under the GNU General Public License version 2 (GPL-2.0). The original
`LICENSE.txt` is included at the repository root.

## Bundled third-party and Typecho assets

Static assets under `apps/worker/public/` are copied from the Typecho `1.3.1-rc`
distribution for the Admin UI and bundled themes (`default`, `classic-22`).
Copyright and license headers in individual files are preserved. These include
Typecho's bundled JavaScript/CSS libraries (e.g. jQuery, jQuery UI and related
Admin libraries) and theme assets; refer to each file's header and the upstream
Typecho distribution for their respective licenses.

## Source modifications

- **`apps/worker/public/admin/js/timepicker.js`**: The upstream jQuery Timepicker
  Addon used `eval(attrValue)` to parse `time:*` inline data attributes. Cloudflare
  Workers forbids runtime code generation, so this was replaced with a small
  `JSON.parse(attrValue)` helper that falls back to the raw string value on parse
  failure. Allocate `time:*` attributes as JSON values (numbers, booleans, quoted
  strings) for typed settings.

All other static assets are unmodified copies. The Worker, Durable Object,
repositories, templates, tests, and packages in `apps/worker/src`, `apps/worker/test`,
`packages/`, and `scripts/` are new code written for this port.

## Runtime code generation

No runtime `eval`, `new Function`, or dynamic `Function(...)` is used in shipped
Worker code, packages, or (after the patch above) bundled static JavaScript. This is
enforced by `scripts/check-no-eval.mjs` via `npm run check:no-eval`.
