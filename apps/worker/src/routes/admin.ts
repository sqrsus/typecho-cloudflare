import type { Context, Hono } from "hono";
import { csrfTokenForSession, verifySessionCsrfToken } from "../auth/csrf";
import { getAuthenticatedSession } from "../auth/session";
import type { Env } from "../env";
import type { SiteContext } from "../site-context";
import { formatDate } from "../lib/view";
import { readFormValues } from "../lib/form";
import { renderAdminWrite } from "../templates/admin-write";
import { renderManagePage } from "../templates/admin-manage";

type AppContext = Context<{ Bindings: Env }>;

async function requireAdmin(c: AppContext, site: SiteContext): Promise<{ uid: number; screenName: string; token: string } | Response> {
  const session = await getAuthenticatedSession(c, site.users);
  if (!session) {
    const referer = new URL(c.req.url).pathname + new URL(c.req.url).search;
    return c.redirect(`/admin/login.php?referer=${encodeURIComponent(referer)}`, 302);
  }
  return { uid: session.user.uid, screenName: session.user.screenName || session.user.name, token: session.token };
}

export function registerAdminRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.get("/admin/write-post.php", async (c) => writePage(c, site, "post"));
  app.get("/admin/write-page.php", async (c) => writePage(c, site, "page"));
  app.get("/admin/manage-posts.php", async (c) => managePage(c, site, "post"));
  app.get("/admin/manage-pages.php", async (c) => managePage(c, site, "page"));
  app.get("/admin/manage-comments.php", async (c) => managePage(c, site, "comment"));
  app.get("/admin/manage-medias.php", async (c) => managePage(c, site, "media"));
}

async function writePage(c: AppContext, site: SiteContext, kind: "post" | "page"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const cid = Number.parseInt(c.req.query("cid") ?? "", 10) || 0;
  const row = cid > 0 ? site.contents.findById(cid) : undefined;
  const categories = site.metas.listCategories();
  const refs = site.metas.listRefsForContents(row ? [row.cid] : [], "category");
  const tagRefs = row ? site.metas.listRefsForContents([row.cid], "tag").get(row.cid) ?? [] : [];
  const csrf = await csrfTokenForSession(c.env.SESSION_SECRET, auth.token);
  c.header("Cache-Control", "no-store");
  return c.html(renderAdminWrite({
    kind,
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    row,
    categories,
    categoryMids: Object.fromEntries([...refs].map(([cid, refs]) => [cid, refs.map((ref) => ref.mid ?? 0)])),
    sourceText: row ? row.text.replace(/^<!--markdown-->/, "") : "",
    dateValue: row && row.created > 0 ? formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)) : "",
    tagsValue: tagRefs.map((tag) => tag.name).join(","),
    editorSize: site.options.getNumber("editorSize", 350),
  }));
}

async function managePage(c: AppContext, site: SiteContext, kind: "post" | "page" | "comment" | "media"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await csrfTokenForSession(c.env.SESSION_SECRET, auth.token);
  const page = Number.parseInt(c.req.query("page") ?? "", 10) || 1;
  const keywords = c.req.query("keywords") ?? "";
  const pageSize = site.options.getNumber("pageSize", 10);
  let rows: Array<{ id: number; label: string; editUrl: string; date: string; status: string; extra: string }> = [];
  let total = 0;
  if (kind === "post" || kind === "page") {
    const result = site.contents.listAdmin(kind, { keywords, page, pageSize });
    total = result.total;
    rows = result.rows.map((row) => ({
      id: row.cid,
      label: row.title,
      editUrl: `/admin/write-${kind}.php?cid=${row.cid}`,
      date: formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)),
      status: row.status,
      extra: String(row.commentsNum),
    }));
  } else if (kind === "comment") {
    const result = site.comments.listAdmin({ status: c.req.query("status") ?? "", keyword: keywords, page, pageSize });
    total = result.total;
    rows = result.rows.map((row) => ({
      id: row.coid,
      label: `${row.author}: ${row.text.slice(0, 40)}`,
      editUrl: `/admin/manage-comments.php?coid=${row.coid}`,
      date: formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)),
      status: row.status,
      extra: row.postTitle,
    }));
  } else {
    total = site.contents.countAttachments(keywords);
    rows = site.contents.listAttachments(pageSize, (page - 1) * pageSize, keywords).map((row) => ({
      id: row.cid,
      label: row.title,
      editUrl: `/admin/manage-medias.php?cid=${row.cid}`,
      date: formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)),
      status: row.status,
      extra: `${row.attachment.size} bytes`,
    }));
  }
  c.header("Cache-Control", "no-store");
  return c.html(renderManagePage({
    kind, csrfToken: csrf, screenName: auth.screenName, siteTitle: site.options.getString("title", "Hello World"),
    rows, page, totalPages: Math.max(1, Math.ceil(total / pageSize)), keywords, statusFilter: c.req.query("status") ?? "",
  }));
}

export async function handleContentEdit(c: AppContext, site: SiteContext, kind: "post" | "page"): Promise<Response> {
  const session = await getAuthenticatedSession(c, site.users);
  if (!session) return c.json(false, 403 as never);
  const form = await readFormValues(c);
  const token = form["_"]?.[0] ?? c.req.query("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, session.token, token))) {
    return c.html("Forbidden", 403);
  }
  const save = (await import("../lib/content-service")).saveContent;
  const result = await save(site, {
    type: kind,
    cid: Number.parseInt(form.cid?.[0] ?? "", 10) || 0,
    authorId: session.user.uid,
    title: form.title?.[0] ?? "",
    slug: form.slug?.[0] ?? "",
    text: form.text?.[0] ?? "",
    markdown: form.markdown?.[0] === "1",
    publish: form.do?.[0] !== "save",
    visibility: form.visibility?.[0] ?? "publish",
    password: form.password?.[0] ?? "",
    date: form.date?.[0] ?? "",
    order: Number.parseInt(form.order?.[0] ?? "", 10) || 0,
    template: form.template?.[0] ?? "",
    parent: 0,
    allowComment: form.allowComment?.[0] === "1",
    allowPing: form.allowPing?.[0] === "1",
    allowFeed: form.allowFeed?.[0] === "1",
    categories: (form["category[]"] ?? []).map((value) => Number.parseInt(value, 10)).filter((value) => value > 0),
    tags: form.tags?.[0] ?? "",
    fields: Object.fromEntries(Object.entries(form).filter(([key]) => key.startsWith("fields[") && key.endsWith("]"))),
  });
  return c.json({ cid: result.cid, slug: result.slug, status: result.status });
}
