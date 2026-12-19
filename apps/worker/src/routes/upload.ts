import { createRandomToken } from "@typecho-cloudflare/core";
import type { Context, Hono } from "hono";
import { verifySessionCsrfToken } from "../auth/csrf";
import { getAuthenticatedSession } from "../auth/session";
import type { Env } from "../env";
import { readFormValues } from "../lib/form";
import { recordAudit } from "../db/database";
import type { SiteContext } from "../site-context";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// SVG is intentionally excluded: it is an executable document and would be
// served from the media origin with image/svg+xml.
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "ico"]);
const ALLOWED_EXTENSIONS = new Set([
  ...IMAGE_EXTENSIONS,
  "txt", "md", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "zip", "gz", "tar", "mp3", "mp4", "webm", "ogg", "wav",
]);
const MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon",
  txt: "text/plain", md: "text/markdown", pdf: "application/pdf", zip: "application/zip",
};

function json(c: Context, value: unknown, status: 200 | 400 | 403 | 404 | 413 = 200): Response {
  c.header("Cache-Control", "no-store");
  return c.json(value, status);
}

function safeExtension(name: string): string {
  const base = name.replace(/["<>]/g, "").replace(/\\/g, "/").split("/").pop() ?? "";
  const index = base.lastIndexOf(".");
  return index >= 0 ? base.slice(index + 1).toLowerCase() : "";
}

export function registerUploadRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.post("/action/upload", async (c) => {
    const session = await getAuthenticatedSession(c, site.users);
    if (!session) return json(c, false, 403);
    const form = await c.req.formData().catch(() => null);
    if (!form) return json(c, false, 400);
    const values = await readFormValues(c);
    const token = values["_"]?.[0] ?? c.req.query("_") ?? "";
    if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, session.token, token))) return json(c, false, 403);

    const file = form.get("file") ?? Array.from(form.values()).find((value) => value instanceof File);
    if (!(file instanceof File) || file.size === 0) return json(c, false, 400);
    const extension = safeExtension(file.name);
    if (!ALLOWED_EXTENSIONS.has(extension)) return json(c, false, 400);
    if (file.size > MAX_UPLOAD_BYTES) return json(c, false, 413);

    const modify = values.do?.[0] === "modify";
    const targetCid = Number.parseInt(values.cid?.[0] ?? "", 10) || 0;
    const existing = modify && targetCid > 0 ? site.contents.findAttachment(targetCid) : undefined;
    if (modify && !existing) return json(c, false, 404);
    if (existing && safeExtension(existing.attachment.name) !== extension) return json(c, false, 400);

    const now = new Date();
    const key = existing?.attachment.key ?? `usr/uploads/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${createRandomToken(12)}.${extension}`;
    const mime = existing?.attachment.mime ?? MIME_TYPES[extension] ?? "application/octet-stream";
    await c.env.MEDIA.put(key, new Uint8Array(await file.arrayBuffer()), {
      httpMetadata: { contentType: mime },
    });

    const data = JSON.stringify({ name: file.name, path: key, key, size: file.size, type: extension, mime });
    const parentCid = !modify && targetCid > 0 && site.contents.findById(targetCid) ? targetCid : 0;
    const timestamp = Math.floor(Date.now() / 1000);
    const cid = existing
      ? existing.cid
      : site.contents.insert({
          title: file.name,
          slug: file.name,
          created: timestamp,
          modified: timestamp,
          text: data,
          rendered: "",
          excerpt: "",
          order: 0,
          authorId: session.user.uid,
          template: null,
          type: "attachment",
          status: "publish",
          password: null,
          commentsNum: 0,
          allowComment: "1",
          allowPing: "0",
          allowFeed: "1",
          parent: parentCid,
        });
    if (existing) site.contents.updateText(existing.cid, data);
    recordAudit(site.db, modify ? "upload.modified" : "upload.created", session.user.name, { cid, key });

    const siteUrl = (site.options.getString("siteUrl", "") || new URL(c.req.url).origin).replace(/\/+$/, "");
    const url = `${(c.env.MEDIA_PUBLIC_URL ?? siteUrl).replace(/\/+$/, "")}/${key}`;
    const permalink = `${siteUrl}/attachment/${cid}/`;
    return json(c, [url, {
      cid,
      title: file.name,
      type: extension,
      size: file.size,
      bytes: `${Math.ceil(file.size / 1024)} Kb`,
      isImage: IMAGE_EXTENSIONS.has(extension),
      url,
      permalink,
    }]);
  });
}
