import type { Context, Hono } from "hono";
import { csrfTokenForSession, verifySessionCsrfToken } from "../auth/csrf";
import { getAuthenticatedSession } from "../auth/session";
import type { Env } from "../env";
import type { SiteContext } from "../site-context";
import { formatDate } from "../lib/view";
import { recordAudit } from "../db/database";
import { readFormValues } from "../lib/form";
import { renderAdminWrite } from "../templates/admin-write";
import { renderAdminPlaceholder, renderCategoriesPage, renderCategoryForm, renderOptionsPage, renderProfilePage, renderTagsPage, renderThemesPage, type OptionField } from "../templates/admin-pages";
import { createSessionToken, hashPassword } from "@typecho-cloudflare/core";
import { setSessionCookies } from "../auth/session";
import { getPasswordIterations } from "../auth/session";
import { renderCommentEdit, renderManagePage, type BulkButton, type StatusTab } from "../templates/admin-manage";
import { renderMediaEdit } from "../templates/admin-media";
import { renderPreviewPage } from "../templates/admin-preview";
import { isImageAttachment } from "../db/contents";
import { renderContent, stripMarkdownMarker } from "../lib/markdown";
import { ROBES_OPTION_DEFAULTS } from "../templates/robes";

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
  app.get("/admin/profile.php", async (c) => profilePage(c, site));
  app.get("/admin/manage-categories.php", async (c) => manageCategoriesPage(c, site));
  app.get("/admin/category.php", async (c) => categoryFormPage(c, site));
  app.get("/admin/manage-tags.php", async (c) => manageTagsPage(c, site));
  app.get("/admin/themes.php", async (c) => themesPage(c, site));
  app.get("/admin/options-theme.php", async (c) => optionsThemePage(c, site));
  app.get("/admin/options-general.php", async (c) => optionsPage(c, site, "general"));
  app.get("/admin/options-discussion.php", async (c) => optionsPage(c, site, "discussion"));
  app.get("/admin/options-reading.php", async (c) => optionsPage(c, site, "reading"));
  app.get("/admin/options-permalink.php", async (c) => optionsPage(c, site, "permalink"));
  for (const placeholder of ["plugins.php", "options-plugin.php", "backup.php", "upgrade.php", "theme-editor.php", "manage-users.php", "user.php", "register.php"]) {
    app.get(`/admin/${placeholder}`, async (c) => placeholderPage(c, site, placeholder));
  }

  app.post("/action/users-profile", (c) => profileAction(c, site));
  app.post("/action/contents-attachment-edit", (c) => attachmentAction(c, site));
  app.post("/action/metas-category-edit", (c) => categoryAction(c, site));
  app.post("/action/metas-tag-edit", (c) => tagAction(c, site));
  app.get("/action/metas-category-edit", (c) => categoryAction(c, site));
  app.get("/action/metas-tag-edit", (c) => tagAction(c, site));
  app.get("/action/themes-edit", (c) => themesAction(c, site));
  app.post("/action/comments-edit", (c) => commentsAction(c, site));
  app.get("/action/comments-edit", (c) => commentsAction(c, site));
  app.post("/action/options-general", (c) => optionsAction(c, site, "general"));
  app.post("/action/options-discussion", (c) => optionsAction(c, site, "discussion"));
  app.post("/action/options-reading", (c) => optionsAction(c, site, "reading"));
  app.post("/action/options-permalink", (c) => optionsAction(c, site, "permalink"));
  app.post("/action/options-theme", (c) => optionsThemeAction(c, site));
}

async function writePage(c: AppContext, site: SiteContext, kind: "post" | "page"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const cid = Number.parseInt(c.req.query("cid") ?? "", 10) || 0;
  const row = cid > 0 ? site.contents.findById(cid) : undefined;
  const categories = site.metas.listCategories();
  const refs = site.metas.listRefsForContents(row ? [row.cid] : [], "category");
  const tagRefs = row ? site.metas.listRefsForContents([row.cid], "tag").get(row.cid) ?? [] : [];
  const fields = row
    ? site.fields.list(row.cid).map((field) => {
        const value = site.fields.decode(field);
        return {
          name: field.name,
          type: field.type,
          value: typeof value === "string" ? value : JSON.stringify(value ?? ""),
        };
      })
    : [];
  const attachments = row
    ? site.contents.listAttachmentsForParent(row.cid).map((attachment) => ({
        cid: attachment.cid,
        title: attachment.title,
        url: mediaPublicUrl(c, site, attachment.attachment.key),
        isImage: isImageAttachment(attachment.attachment),
        sizeLabel: `${Math.ceil(attachment.attachment.size / 1024)} KB`,
      }))
    : [];
  const pages = site.db.all<{ cid: number; title: string }>(
    `SELECT cid, title FROM typecho_contents WHERE type = 'page' AND status <> 'draft' ORDER BY created DESC LIMIT 200`,
  ).filter((page) => page.cid !== cid);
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
    fields,
    attachments,
    pages,
    parent: row?.parent ?? 0,
    order: row?.order ?? 0,
    template: row?.template ?? "",
    autoSave: site.options.getBoolean("autoSave", false),
  }));
}

function queryString(values: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

function buildStatusTabs(path: string, keywords: string, current: string, statuses: Array<{ value: string; label: string }>): StatusTab[] {
  return statuses.map((status) => ({
    label: status.label,
    current: current === status.value,
    href: `${path}?${queryString({ keywords, status: status.value })}`,
  }));
}

function siteBaseUrl(c: AppContext, site: SiteContext): string {
  return (site.options.getString("siteUrl", "") || new URL(c.req.url).origin).replace(/\/+$/, "");
}

function mediaPublicUrl(c: AppContext, site: SiteContext, key: string): string {
  const base = c.env.MEDIA_PUBLIC_URL ?? siteBaseUrl(c, site);
  return `${base.replace(/\/+$/, "")}/${key}`;
}

async function commentEditPage(c: AppContext, site: SiteContext, auth: { uid: number; screenName: string; token: string }, coid: number): Promise<Response> {
  const row = site.comments.findById(coid);
  if (!row) return c.redirect("/admin/manage-comments.php", 302);
  const post = site.contents.findById(row.cid);
  const csrf = await adminCsrf(c, auth.token);
  const base = siteBaseUrl(c, site);
  const postPermalink = post
    ? post.type === "page"
      ? `${base}/${encodeURIComponent(post.slug)}.html`
      : `${base}/archives/${post.cid}/`
    : base;
  c.header("Cache-Control", "no-store");
  return c.html(renderCommentEdit({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    comment: {
      coid: row.coid,
      cid: row.cid,
      author: row.author,
      mail: row.mail ?? "",
      url: row.url ?? "",
      ip: row.ip ?? "",
      agent: row.agent ?? "",
      text: row.text,
      status: row.status,
      date: formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)),
      parent: row.parent,
    },
    postTitle: post?.title ?? `内容 #${row.cid}`,
    postPermalink,
  }));
}

async function mediaEditPage(c: AppContext, site: SiteContext, auth: { uid: number; screenName: string; token: string }, cid: number): Promise<Response> {
  const row = site.contents.findAttachment(cid);
  if (!row) return c.redirect("/admin/manage-medias.php", 302);
  const csrf = await adminCsrf(c, auth.token);
  const parents = site.db.all<{ cid: number; title: string; type: string }>(
    `SELECT cid, title, type FROM typecho_contents WHERE type IN ('post', 'page') ORDER BY created DESC LIMIT 200`,
  );
  c.header("Cache-Control", "no-store");
  return c.html(renderMediaEdit({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    attachment: {
      cid: row.cid,
      title: row.title,
      name: row.attachment.name,
      key: row.attachment.key,
      type: row.attachment.type,
      mime: row.attachment.mime,
      size: row.attachment.size,
      date: formatDate(row.created, "Y-m-d H:i", site.options.getNumber("timezone", 28800)),
      parent: row.parent,
      permalink: `${siteBaseUrl(c, site)}/attachment/${row.cid}/`,
      publicUrl: mediaPublicUrl(c, site, row.attachment.key),
      isImage: isImageAttachment(row.attachment),
    },
    parents,
  }));
}

async function managePage(c: AppContext, site: SiteContext, kind: "post" | "page" | "comment" | "media"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  if (kind === "comment") {
    const coid = Number.parseInt(c.req.query("coid") ?? "", 10) || 0;
    if (coid > 0) return commentEditPage(c, site, auth, coid);
  }
  if (kind === "media") {
    const cid = Number.parseInt(c.req.query("cid") ?? "", 10) || 0;
    if (cid > 0) return mediaEditPage(c, site, auth, cid);
  }
  const csrf = await csrfTokenForSession(c.env.SESSION_SECRET, auth.token);
  const page = Number.parseInt(c.req.query("page") ?? "", 10) || 1;
  const keywords = c.req.query("keywords") ?? "";
  const statusFilter = c.req.query("status") ?? "";
  const pageSize = site.options.getNumber("pageSize", 10);
  let rows: Array<{ id: number; label: string; editUrl: string; date: string; status: string; extra: string }> = [];
  let total = 0;
  if (kind === "post" || kind === "page") {
    const result = site.contents.listAdmin(kind, { status: statusFilter, keywords, page, pageSize });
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
    const result = site.comments.listAdmin({ status: statusFilter, keyword: keywords, page, pageSize });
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

  let statusTabs: StatusTab[] = [];
  let bulkAction: string | undefined;
  let bulkButtons: BulkButton[] = [];
  let itemName: "cid[]" | "coid[]" = "cid[]";
  const listPath = kind === "post"
    ? "/admin/manage-posts.php"
    : kind === "page"
      ? "/admin/manage-pages.php"
      : kind === "comment"
        ? "/admin/manage-comments.php"
        : "/admin/manage-medias.php";
  if (kind === "post" || kind === "page") {
    statusTabs = buildStatusTabs(listPath, keywords, statusFilter, [
      { value: "", label: "全部" },
      { value: "publish", label: "已发布" },
      { value: "draft", label: "草稿" },
      { value: "waiting", label: "待审核" },
      { value: "private", label: "私密" },
      { value: "hidden", label: "隐藏" },
    ]);
    bulkAction = kind === "post" ? "/action/contents-post-edit" : "/action/contents-page-edit";
    bulkButtons = [
      { label: "删除", do: "delete", confirm: "确定删除所选内容吗？" },
      { label: "标记为已发布", do: "mark", status: "publish" },
      { label: "标记为待审核", do: "mark", status: "waiting" },
      { label: "标记为私密", do: "mark", status: "private" },
      { label: "标记为隐藏", do: "mark", status: "hidden" },
    ];
  } else if (kind === "comment") {
    statusTabs = buildStatusTabs(listPath, keywords, statusFilter, [
      { value: "", label: "全部" },
      { value: "approved", label: "已通过" },
      { value: "waiting", label: "待审核" },
      { value: "spam", label: "垃圾" },
    ]);
    bulkAction = "/action/comments-edit";
    itemName = "coid[]";
    bulkButtons = [
      { label: "通过", do: "approved" },
      { label: "待审核", do: "waiting" },
      { label: "标记垃圾", do: "spam" },
      { label: "删除垃圾", do: "delete-spam", confirm: "确定删除全部垃圾评论吗？" },
      { label: "删除", do: "delete", confirm: "确定删除所选评论吗？" },
    ];
  } else {
    bulkAction = "/action/contents-attachment-edit";
    bulkButtons = [{ label: "删除", do: "delete-many", confirm: "确定删除所选附件及其 R2 文件吗？此操作不可恢复。" }];
  }

  const baseQuery = queryString({ keywords, status: statusFilter });
  c.header("Cache-Control", "no-store");
  return c.html(renderManagePage({
    kind, csrfToken: csrf, screenName: auth.screenName, siteTitle: site.options.getString("title", "Hello World"),
    rows, page, totalPages: Math.max(1, Math.ceil(total / pageSize)), keywords, statusFilter,
    statusTabs, bulkAction, bulkButtons, itemName, baseQuery,
  }));
}

/** Bulk mark/delete for posts/pages used by the manage-* screens. */
export async function contentEditAction(
  c: AppContext,
  site: SiteContext,
  kind: "post" | "page",
  parsedForm?: Record<string, string[]>,
): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const values = parsedForm ?? (await readFormValues(c));
  const supplied = values["_"]?.[0] ?? c.req.query("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, auth.token, supplied))) {
    return c.html("Forbidden", 403);
  }
  const doValue = c.req.query("do") ?? values.do?.[0] ?? "";
  const cids = (values["cid[]"] ?? []).map((value) => Number.parseInt(value, 10)).filter((value) => value > 0);
  if (doValue === "delete") {
    site.contents.deleteMany(cids);
    site.cache.invalidateContent(site.options.getString("siteUrl", ""), undefined, "content.deleted");
    recordAudit(site.db, `${kind}.deleted`, auth.screenName, { cids });
  } else if (doValue === "mark") {
    const status = c.req.query("status") ?? values.status?.[0] ?? "";
    if (["publish", "waiting", "hidden", "private"].includes(status)) {
      site.contents.setStatusMany(cids, status);
      site.cache.invalidateContent(site.options.getString("siteUrl", ""), cids[0], "content.marked");
      recordAudit(site.db, `${kind}.marked`, auth.screenName, { cids, status });
    }
  }
  return redirectBack(c, `/admin/manage-${kind}s.php`);
}

export async function handleContentEdit(c: AppContext, site: SiteContext, kind: "post" | "page"): Promise<Response> {
  const session = await getAuthenticatedSession(c, site.users);
  if (!session) return c.json(false, 403 as never);
  const form = await readFormValues(c);
  const doValue = c.req.query("do") ?? form.do?.[0] ?? "";
  if (doValue === "mark" || doValue === "delete") {
    return contentEditAction(c, site, kind, form);
  }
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
    parent: Number.parseInt(form.parent?.[0] ?? "", 10) || 0,
    allowComment: form.allowComment?.[0] === "1",
    allowPing: form.allowPing?.[0] === "1",
    allowFeed: form.allowFeed?.[0] === "1",
    categories: (form["category[]"] ?? []).map((value) => Number.parseInt(value, 10)).filter((value) => value > 0),
    tags: form.tags?.[0] ?? "",
    fields: Object.fromEntries(
      Object.entries(form)
        .filter(([key]) => key.startsWith("fields[") && key.endsWith("]"))
        .map(([key, value]) => [key.slice("fields[".length, -1), value]),
    ),
  });
  site.cache.invalidateContent(site.options.getString("siteUrl", ""), result.cid, "content.saved");
  recordAudit(site.db, "content.saved", session.user.name, { cid: result.cid, type: kind, status: result.status });
  if (c.req.header("X-Requested-With") === "XMLHttpRequest" || (c.req.header("Accept") ?? "").includes("application/json")) {
    return c.json({ cid: result.cid, slug: result.slug, status: result.status });
  }
  const notice = result.status === "draft" ? "content-draft-saved" : "content-published";
  return c.redirect(`/admin/manage-${kind}s.php?notice=${notice}&cid=${result.cid}`, 302);
}


async function adminCsrf(c: AppContext, token: string): Promise<string> {
  return csrfTokenForSession(c.env.SESSION_SECRET, token);
}

async function verifyActionToken(c: AppContext, site: SiteContext, token: string): Promise<{ form: Record<string, string[]> } | Response> {
  const values = await readFormValues(c);
  const supplied = values["_"]?.[0] ?? c.req.query("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, token, supplied))) {
    return c.html("Forbidden", 403);
  }
  return { form: values };
}

function redirectBack(c: AppContext, fallback = "/admin/"): Response {
  const referer = c.req.header("Referer");
  if (referer) {
    try {
      const url = new URL(referer);
      if (url.origin === new URL(c.req.url).origin && url.pathname.startsWith("/admin/")) {
        return c.redirect(`${url.pathname}${url.search}`, 302);
      }
    } catch {
      // ignore malformed referer
    }
  }
  return c.redirect(fallback, 302);
}

async function profilePage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const user = site.users.findByUid(auth.uid);
  if (!user) return c.redirect("/admin/login.php", 302);
  const csrf = await adminCsrf(c, auth.token);
  const categories = site.contents.listCategories();
  const notice = c.req.query("notice") ?? "";
  const kind = c.req.query("kind") === "error" ? "error" : "success";
  c.header("Cache-Control", "no-store");
  return c.html(renderProfilePage({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    active: "profile",
    user: { screenName: user.screenName || user.name, name: user.name, mail: user.mail, url: user.url },
    postsNum: categories.reduce((sum, category) => sum + category.count, 0),
    commentsNum: 0,
    categoriesNum: categories.length,
    logged: user.logged > 0 ? formatDate(user.logged, "Y-m-d H:i", site.options.getNumber("timezone", 28800)) : "",
    notices: notice ? [{ kind: kind as "success" | "error", message: notice }] : [],
    options: {
      markdown: site.options.getBoolean("markdown", true),
      autoSave: site.options.getBoolean("autoSave", false),
      defaultAllowComment: site.options.getBoolean("defaultAllowComment", true),
      defaultAllowPing: site.options.getBoolean("defaultAllowPing", true),
      defaultAllowFeed: site.options.getBoolean("defaultAllowFeed", true),
      xmlrpcMarkdown: site.options.getBoolean("xmlrpcMarkdown", false),
    },
  }));
}

async function profileAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const verified = await verifyActionToken(c, site, auth.token);
  if (verified instanceof Response) return verified;
  const form = verified.form;
  const doValue = c.req.query("do") ?? form.do?.[0] ?? "";
  const notice: string[] = [];
  if (doValue === "profile") {
    const mail = (form.mail?.[0] ?? "").trim();
    const screenName = (form.screenName?.[0] ?? "").trim() || auth.screenName;
    const url = (form.url?.[0] ?? "").trim();
    if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      notice.push("kind=error", "msg=" + encodeURIComponent("电子邮箱格式错误"));
    } else {
      site.users.updateProfile(auth.uid, { mail, screenName, url });
      notice.push("kind=success", "msg=" + encodeURIComponent("您的档案已经更新"));
    }
  } else if (doValue === "password") {
    const password = form.password?.[0] ?? "";
    const confirm = form.confirm?.[0] ?? "";
    if (password.length < 6) {
      notice.push("kind=error", "msg=" + encodeURIComponent("为了保证账户安全, 请输入至少六位的密码"));
    } else if (password !== confirm) {
      notice.push("kind=error", "msg=" + encodeURIComponent("两次输入的密码不一致"));
    } else {
      const hash = await hashPassword(password, { iterations: getPasswordIterations(c.env) });
      const newVersion = site.users.updatePassword(auth.uid, hash);
      const now = Math.floor(Date.now() / 1000);
      const token = await createSessionToken(c.env.SESSION_SECRET, { uid: auth.uid, v: newVersion, iat: now, exp: now + 24 * 60 * 60 });
      setSessionCookies(c, { uid: auth.uid, token, remember: false });
      notice.push("kind=success", "msg=" + encodeURIComponent("密码已经成功修改"));
    }
  } else if (doValue === "options") {
    const defaultAllow = form["defaultAllow[]"] ?? [];
    site.options.setMany({
      markdown: form.markdown?.[0] === "1" ? 1 : 0,
      autoSave: form.autoSave?.[0] === "1" ? 1 : 0,
      defaultAllowComment: defaultAllow.includes("comment") ? 1 : 0,
      defaultAllowPing: defaultAllow.includes("ping") ? 1 : 0,
      defaultAllowFeed: defaultAllow.includes("feed") ? 1 : 0,
    });
    site.options.save();
    notice.push("kind=success", "msg=" + encodeURIComponent("设置已经保存"));
  }
  c.header("Cache-Control", "no-store");
  return c.redirect(`/admin/profile.php?${notice.join("&")}`, 302);
}

async function manageCategoriesPage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await adminCsrf(c, auth.token);
  c.header("Cache-Control", "no-store");
  return c.html(renderCategoriesPage({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    active: "manage",
    categories: site.metas.listCategories(),
    defaultCategory: site.options.getNumber("defaultCategory", 1),
  }));
}

async function categoryFormPage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const mid = Number.parseInt(c.req.query("mid") ?? "", 10) || 0;
  const current = mid > 0 ? site.metas.findById(mid) : undefined;
  const csrf = await adminCsrf(c, auth.token);
  c.header("Cache-Control", "no-store");
  return c.html(renderCategoryForm({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    categories: site.metas.listCategories(),
    current: current && current.type === "category" ? current : undefined,
    parentId: Number.parseInt(c.req.query("parent") ?? "", 10) || 0,
  }));
}

async function categoryAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const values = await readFormValues(c);
  const supplied = values["_"]?.[0] ?? c.req.query("_") ?? "";
  const doValue = c.req.query("do") ?? values.do?.[0] ?? "";
  if (doValue !== "default") {
    if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, auth.token, supplied))) return c.html("Forbidden", 403);
  }
  const mids = (values["mid[]"] ?? []).map((v) => Number.parseInt(v, 10)).filter((v) => v > 0);
  if (doValue === "insert") {
    const name = (values.name?.[0] ?? "").trim();
    if (!name) return redirectBack(c, "/admin/category.php");
    site.metas.create({
      name,
      slug: (values.slug?.[0] ?? "").trim() || name,
      type: "category",
      description: (values.description?.[0] ?? "").trim(),
      parent: Number.parseInt(values.parent?.[0] ?? "", 10) || 0,
    });
  } else if (doValue === "update") {
    const mid = Number.parseInt(values.mid?.[0] ?? "", 10) || 0;
    const existing = site.metas.findById(mid);
    if (!existing) return c.redirect("/admin/manage-categories.php", 302);
    const parent = Number.parseInt(values.parent?.[0] ?? "", 10) || 0;
    site.metas.update(mid, {
      name: (values.name?.[0] ?? "").trim() || existing.name,
      slug: (values.slug?.[0] ?? "").trim() || existing.slug,
      description: (values.description?.[0] ?? "").trim(),
      parent: parent === mid ? existing.parent : parent,
    });
  } else if (doValue === "delete") {
    for (const mid of mids) site.metas.deleteCategoryAndReassign(mid);
    site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "category.deleted");
  } else if (doValue === "merge") {
    const target = Number.parseInt(values.merge?.[0] ?? "", 10) || 0;
    if (target > 0) site.metas.mergeInto(target, mids);
  } else if (doValue === "sort") {
    site.metas.updateOrder(mids);
    if (c.req.query("__ajax") === "1") return c.json({ success: 1 });
  } else if (doValue === "refresh") {
    for (const mid of mids) site.metas.refreshCount(mid);
  } else if (doValue === "default") {
    const mid = Number.parseInt(c.req.query("mid") ?? values.mid?.[0] ?? "", 10) || 0;
    if (mid > 0 && site.metas.findById(mid)) {
      site.options.setMany({ defaultCategory: mid });
      site.options.save();
    }
  }
  recordAudit(site.db, `category.${doValue || "action"}`, auth.screenName, { mids });
  site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "category.changed");
  return redirectBack(c, "/admin/manage-categories.php");
}

async function manageTagsPage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const mid = Number.parseInt(c.req.query("mid") ?? "", 10) || 0;
  const current = mid > 0 ? site.metas.findById(mid) : undefined;
  const csrf = await adminCsrf(c, auth.token);
  c.header("Cache-Control", "no-store");
  return c.html(renderTagsPage({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    active: "manage",
    tags: site.metas.listTags(),
    current: current && current.type === "tag" ? current : undefined,
  }));
}

async function tagAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const verified = await verifyActionToken(c, site, auth.token);
  if (verified instanceof Response) return verified;
  const values = verified.form;
  const doValue = c.req.query("do") ?? values.do?.[0] ?? "";
  const mids = (values["mid[]"] ?? []).map((v) => Number.parseInt(v, 10)).filter((v) => v > 0);
  if (doValue === "insert") {
    const name = (values.name?.[0] ?? "").trim();
    if (name) site.metas.create({ name, slug: (values.slug?.[0] ?? "").trim() || name, type: "tag" });
  } else if (doValue === "update") {
    const mid = Number.parseInt(values.mid?.[0] ?? "", 10) || 0;
    const existing = site.metas.findById(mid);
    if (existing) {
      site.metas.update(mid, { name: (values.name?.[0] ?? "").trim() || existing.name, slug: (values.slug?.[0] ?? "").trim() || existing.slug });
    }
  } else if (doValue === "delete") {
    for (const mid of mids) site.metas.delete(mid);
  } else if (doValue === "merge") {
    const targetName = (values.merge?.[0] ?? "").trim();
    if (targetName) {
      const tag = site.metas.ensureTags(targetName)[0];
      if (tag) site.metas.mergeInto(tag.mid, mids);
    }
  } else if (doValue === "refresh") {
    for (const mid of mids) site.metas.refreshCount(mid);
  }
  recordAudit(site.db, `tag.${doValue || "action"}`, auth.screenName, { mids });
  site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "tag.changed");
  return redirectBack(c, "/admin/manage-tags.php");
}

async function themesPage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await adminCsrf(c, auth.token);
  const active = site.options.getString("theme", "default");
  c.header("Cache-Control", "no-store");
  return c.html(renderThemesPage({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    active: "manage",
    themes: [
      { name: "default", title: "Default", author: "Typecho Team", version: "1.2", description: "默认主题", active: active !== "classic-22" && active !== "robes", screen: "/usr/themes/default/screenshot.png" },
      { name: "classic-22", title: "Classic 22", author: "Typecho Team", version: "1.0", description: "Classic 22 主题", active: active === "classic-22", screen: "/usr/themes/classic-22/screenshot.png" },
      { name: "robes", title: "Robes", author: "Robes", version: "1.1", description: "平凡的日子也是限量版 · 社交风格主题", active: active === "robes", screen: "/usr/themes/robes/screenshot.png" },
    ],
  }));
}

async function themesAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const params = new URLSearchParams(new URL(c.req.url).search);
  const form = await readFormValues(c);
  const supplied = form["_"]?.[0] ?? params.get("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, auth.token, supplied))) return c.html("Forbidden", 403);
  const change = params.get("change");
  if (change === "default" || change === "classic-22" || change === "robes") {
    const oldTheme = site.options.getString("theme", "default");
    if (oldTheme !== change) {
      site.db.run("DELETE FROM typecho_options WHERE name = ? AND user = 0", `theme:${oldTheme}`);
    }
    site.options.setMany({ theme: change });
    site.options.save();
    site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "theme.changed");
    recordAudit(site.db, "theme.changed", auth.screenName, { theme: change });
  }
  return redirectBack(c, "/admin/themes.php");
}

async function commentsAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const values = await readFormValues(c);
  const supplied = values["_"]?.[0] ?? c.req.query("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, auth.token, supplied))) return c.html("Forbidden", 403);
  const doValue = c.req.query("do") ?? values.do?.[0] ?? "";
  const coids = (values["coid[]"] ?? values.coid ?? []).map((v) => Number.parseInt(v, 10)).filter((v) => v > 0);
  const cid = Number.parseInt(c.req.query("cid") ?? values.cid?.[0] ?? "", 10) || undefined;
  recordAudit(site.db, `comment.${doValue || "action"}`, auth.screenName, { coids, cid: cid ?? null });
  if (doValue === "approved") site.comments.updateStatus(coids, "approved", cid);
  else if (doValue === "waiting") site.comments.updateStatus(coids, "waiting", cid);
  else if (doValue === "spam") site.comments.updateStatus(coids, "spam", cid);
  else if (doValue === "delete") site.comments.delete(coids, cid);
  else if (doValue === "delete-spam") site.comments.deleteSpam(cid);
  else if (doValue === "edit") {
    const coid = Number.parseInt(values.coid?.[0] ?? c.req.query("coid") ?? "", 10) || 0;
    if (coid > 0) {
      const existing = site.comments.findById(coid);
      if (existing) {
        site.comments.updateText(coid, {
          author: (values.author?.[0] ?? existing.author).trim() || existing.author || "访客",
          mail: (values.mail?.[0] ?? existing.mail ?? "").trim(),
          url: (values.url?.[0] ?? existing.url ?? "").trim(),
          text: (values.text?.[0] ?? existing.text).trim(),
        });
      }
    }
  } else if (doValue === "reply") {
    const parent = Number.parseInt(values.coid?.[0] ?? c.req.query("coid") ?? "", 10) || 0;
    const parentRow = parent > 0 ? site.comments.findById(parent) : undefined;
    if (parentRow) {
      const text = (values.text?.[0] ?? "").trim();
      if (text) {
        site.comments.insert({
          cid: parentRow.cid,
          created: Math.floor(Date.now() / 1000),
          author: auth.screenName,
          authorId: auth.uid,
          ownerId: parentRow.ownerId,
          mail: site.users.findByUid(auth.uid)?.mail ?? null,
          text,
          type: "comment",
          status: "approved",
          parent,
        });
        site.comments.refreshContentCount(parentRow.cid);
      }
    }
  }
  site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "comment.moderated");
  return redirectBack(c, "/admin/manage-comments.php");
}

async function attachmentAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const verified = await verifyActionToken(c, site, auth.token);
  if (verified instanceof Response) return verified;
  const values = verified.form;
  const doValue = c.req.query("do") ?? values.do?.[0] ?? "";
  const single = Number.parseInt(values.cid?.[0] ?? c.req.query("cid") ?? "", 10) || 0;
  const cids = (values["cid[]"] ?? []).map((value) => Number.parseInt(value, 10)).filter((value) => value > 0);

  if (doValue === "update") {
    const existing = single > 0 ? site.contents.findAttachment(single) : undefined;
    if (!existing) return c.redirect("/admin/manage-medias.php", 302);
    const title = (values.title?.[0] ?? "").trim();
    if (title) site.contents.updateTitle(single, title);
    const parentRaw = values.parent?.[0];
    if (parentRaw !== undefined) {
      const parent = Number.parseInt(parentRaw, 10) || 0;
      site.contents.setAttachmentParent(single, parent > 0 ? parent : 0);
    }
    recordAudit(site.db, "upload.updated", auth.screenName, { cid: single });
    return redirectBack(c, "/admin/manage-medias.php");
  }

  if (doValue === "delete" || doValue === "delete-many") {
    const targets = cids.length > 0 ? cids : single > 0 ? [single] : [];
    if (targets.length === 0) return c.redirect("/admin/manage-medias.php", 302);
    const deleted: number[] = [];
    for (const cid of targets) {
      const row = site.contents.findAttachment(cid);
      if (!row) continue;
      const key = row.attachment.key;
      if (key) {
        if (!key.startsWith("usr/uploads/")) {
          return c.html("拒绝删除上传目录之外的 R2 对象", 400);
        }
        try {
          await c.env.MEDIA.delete(key);
        } catch (error) {
          console.error("R2 delete failed", error);
          return c.html("删除失败：R2 对象未能删除，数据库记录已保留。", 502);
        }
      }
      site.contents.delete(cid);
      deleted.push(cid);
    }
    site.cache.invalidate(site.options.getString("siteUrl", ""), ["/"], "media.deleted");
    recordAudit(site.db, "upload.deleted", auth.screenName, { cids: deleted });
    return redirectBack(c, "/admin/manage-medias.php");
  }

  return c.redirect("/admin/manage-medias.php", 302);
}

export async function previewAction(c: AppContext, site: SiteContext): Promise<Response> {
  const session = await getAuthenticatedSession(c, site.users);
  if (!session) return c.html("Forbidden", 403);
  const form = await readFormValues(c);
  const token = form["_"]?.[0] ?? c.req.query("_") ?? "";
  if (!(await verifySessionCsrfToken(c.env.SESSION_SECRET, session.token, token))) {
    return c.html("Forbidden", 403);
  }
  const source = stripMarkdownMarker(form.text?.[0] ?? "");
  const markdown = form.markdown?.[0] === "1" && site.options.getBoolean("markdown", true);
  const rendered = renderContent(source, markdown);
  c.header("Cache-Control", "no-store");
  return c.html(renderPreviewPage({
    siteTitle: site.options.getString("title", "Hello World"),
    title: (form.title?.[0] ?? "").trim() || "未命名文档",
    bodyHtml: rendered.rendered,
  }));
}

async function placeholderPage(c: AppContext, site: SiteContext, file: string): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await adminCsrf(c, auth.token);
  const titles: Record<string, string> = {
    "plugins.php": "插件",
    "options-plugin.php": "设置插件",
    "backup.php": "备份",
    "upgrade.php": "升级",
    "theme-editor.php": "编辑当前外观",
    "manage-users.php": "管理用户",
    "user.php": "新增用户",
    "register.php": "注册",
  };
  c.header("Cache-Control", "no-store");
  return c.html(renderAdminPlaceholder({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
  }, titles[file] ?? file, "此页面在当前移植版本中不可用。"));
}

async function optionsPage(c: AppContext, site: SiteContext, tab: "general" | "discussion" | "reading" | "permalink"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await adminCsrf(c, auth.token);
  const tabs = [
    { label: "基本", href: "/admin/options-general.php", current: tab === "general" },
    { label: "评论", href: "/admin/options-discussion.php", current: tab === "discussion" },
    { label: "阅读", href: "/admin/options-reading.php", current: tab === "reading" },
    { label: "永久链接", href: "/admin/options-permalink.php", current: tab === "permalink" },
  ];
  let fields: OptionField[] = [];
  if (tab === "general") {
    fields = [
      { name: "title", label: "站点名称", type: "text", value: site.options.getString("title", "") },
      { name: "siteUrl", label: "站点地址", type: "text", value: site.options.getString("siteUrl", "") },
      { name: "description", label: "站点描述", type: "text", value: site.options.getString("description", "") },
      { name: "keywords", label: "站点关键字", type: "text", value: site.options.getString("keywords", "") },
      { name: "timezone", label: "时区", type: "select", value: String(site.options.getNumber("timezone", 28800)), options: [
        { value: "0", label: "UTC" }, { value: "28800", label: "UTC+8" }, { value: "32400", label: "UTC+9" }, { value: "-18000", label: "UTC-5" },
      ] },
      { name: "attachmentTypes", label: "允许上传的文件类型", type: "checkbox", value: site.options.getString("attachmentTypes", "@image@"), options: [
        { value: "@image@", label: "图片" }, { value: "zip", label: "zip" }, { value: "pdf", label: "pdf" },
      ] },
    ];
  } else if (tab === "discussion") {
    fields = [
      { name: "commentDateFormat", label: "评论日期格式", type: "text", value: site.options.getString("commentDateFormat", "") },
      { name: "commentsPageSize", label: "每页评论数", type: "number", value: String(site.options.getNumber("commentsPageSize", 20)) },
      { name: "commentsPageDisplay", label: "评论分页显示", type: "select", value: site.options.getString("commentsPageDisplay", "last"), options: [
        { value: "last", label: "最后一页" }, { value: "first", label: "第一页" },
      ] },
      { name: "commentsOrder", label: "评论排序", type: "select", value: site.options.getString("commentsOrder", "ASC"), options: [
        { value: "ASC", label: "正序" }, { value: "DESC", label: "倒序" },
      ] },
      { name: "commentsRequireModeration", label: "评论审核", type: "radio", value: site.options.getBoolean("commentsRequireModeration", false) ? "1" : "0", options: [
        { value: "0", label: "关闭" }, { value: "1", label: "打开" },
      ] },
      { name: "commentsRequireMail", label: "必须填写邮箱", type: "radio", value: site.options.getBoolean("commentsRequireMail", true) ? "1" : "0", options: [
        { value: "0", label: "关闭" }, { value: "1", label: "打开" },
      ] },
    ];
  } else if (tab === "reading") {
    fields = [
      { name: "postDateFormat", label: "文章日期格式", type: "text", value: site.options.getString("postDateFormat", "Y-m-d") },
      { name: "pageSize", label: "每页文章数", type: "number", value: String(site.options.getNumber("pageSize", 5)) },
      { name: "postsListSize", label: "最近文章数", type: "number", value: String(site.options.getNumber("postsListSize", 10)) },
      { name: "feedFullText", label: "输出全文", type: "radio", value: site.options.getBoolean("feedFullText", true) ? "1" : "0", options: [
        { value: "0", label: "摘要" }, { value: "1", label: "全文" },
      ] },
    ];
  } else {
    fields = [
      { name: "rewrite", label: "启用地址重写", type: "radio", value: site.options.getNumber("rewrite", 0) === 1 ? "1" : "0", options: [
        { value: "0", label: "关闭" }, { value: "1", label: "打开" },
      ] },
    ];
  }
  c.header("Cache-Control", "no-store");
  return c.html(renderOptionsPage({
    csrfToken: csrf,
    screenName: auth.screenName,
    siteTitle: site.options.getString("title", "Hello World"),
    active: "manage",
    action: `/action/options-${tab}`,
    fields,
    tabs,
  }));
}

async function optionsAction(c: AppContext, site: SiteContext, tab: "general" | "discussion" | "reading" | "permalink"): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const verified = await verifyActionToken(c, site, auth.token);
  if (verified instanceof Response) return verified;
  const form = verified.form;
  const patch: Record<string, unknown> = {};
  if (tab === "general") {
    patch.title = (form.title?.[0] ?? "").trim() || site.options.getString("title", "Hello World");
    const siteUrl = (form.siteUrl?.[0] ?? "").trim();
    if (/^https?:\/\/[^\s]+$/.test(siteUrl)) patch.siteUrl = siteUrl.replace(/\/+$/, "");
    patch.description = form.description?.[0] ?? "";
    patch.keywords = form.keywords?.[0] ?? "";
    patch.timezone = Number.parseInt(form.timezone?.[0] ?? "28800", 10) || 0;
    patch.attachmentTypes = (form["attachmentTypes[]"] ?? []).join(",") || "@image@";
  } else if (tab === "discussion") {
    patch.commentDateFormat = form.commentDateFormat?.[0] ?? "F jS, Y";
    patch.commentsPageSize = Math.max(1, Number.parseInt(form.commentsPageSize?.[0] ?? "20", 10) || 20);
    patch.commentsPageDisplay = form.commentsPageDisplay?.[0] === "first" ? "first" : "last";
    patch.commentsOrder = form.commentsOrder?.[0] === "DESC" ? "DESC" : "ASC";
    patch.commentsRequireModeration = form.commentsRequireModeration?.[0] === "1" ? 1 : 0;
    patch.commentsRequireMail = form.commentsRequireMail?.[0] === "1" ? 1 : 0;
  } else if (tab === "reading") {
    patch.postDateFormat = form.postDateFormat?.[0] ?? "Y-m-d";
    patch.pageSize = Math.max(1, Number.parseInt(form.pageSize?.[0] ?? "5", 10) || 5);
    patch.postsListSize = Math.max(1, Number.parseInt(form.postsListSize?.[0] ?? "10", 10) || 10);
    patch.feedFullText = form.feedFullText?.[0] === "1" ? 1 : 0;
  } else {
    patch.rewrite = form.rewrite?.[0] === "1" ? 1 : 0;
  }
  site.options.setMany(patch);
  site.options.save();
  return redirectBack(c, `/admin/options-${tab}.php`);
}


async function optionsThemePage(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const csrf = await adminCsrf(c, auth.token);
  const theme = site.options.getString("theme", "default");
  const config = site.options.get<Record<string, unknown>>(`theme:${theme}`) ?? {};
  const fields: OptionField[] = [
    { name: "logoUrl", label: "网站 Logo", type: "text", value: typeof config.logoUrl === "string" ? config.logoUrl : "" },
    {
      name: "colorSchema",
      label: "外观风格",
      type: "select",
      value: typeof config.colorSchema === "string" ? config.colorSchema : "",
      options: [
        { value: "", label: "自动" }, { value: "light", label: "浅色" }, { value: "dark", label: "深色" }, { value: "customize", label: "自定义" },
      ],
    },
  ];
  if (theme === "robes") {
    const robesValue = (key: keyof typeof ROBES_OPTION_DEFAULTS): string =>
      typeof config[key] === "string" ? (config[key] as string) : ROBES_OPTION_DEFAULTS[key];
    const yesNo = [
      { value: "1", label: "开启" },
      { value: "0", label: "关闭" },
    ];
    fields.length = 0;
    fields.push(
      { group: "基本设置", name: "blogName", label: "博客名称", type: "text", value: robesValue("blogName") },
      { group: "基本设置", name: "logoImage", label: "Logo 图片", type: "text", value: robesValue("logoImage") },
      { group: "基本设置", name: "postAvatar", label: "文章页头像", type: "text", value: robesValue("postAvatar") },
      { group: "基本设置", name: "faviconUrl", label: "Favicon", type: "text", value: robesValue("faviconUrl") },
      { group: "基本设置", name: "ogImage", label: "默认分享图", type: "text", value: robesValue("ogImage") },
      { group: "基本设置", name: "footerText", label: "底部版权", type: "text", value: robesValue("footerText") },
      { group: "基本设置", name: "icpText", label: "备案信息", type: "text", value: robesValue("icpText") },
      { group: "外观样式", name: "darkMode", label: "深色模式", type: "select", value: robesValue("darkMode"), options: [
        { value: "auto", label: "跟随系统" }, { value: "light", label: "默认浅色" },
        { value: "dark", label: "默认深色" }, { value: "switch", label: "用户切换" },
      ] },
      { group: "外观样式", name: "accentColor", label: "强调色", type: "text", value: robesValue("accentColor") },
      { group: "外观样式", name: "bgColor", label: "背景色", type: "text", value: robesValue("bgColor") },
      { group: "外观样式", name: "glassBlur", label: "模糊度", type: "text", value: robesValue("glassBlur"), description: "如 16px、20px" },
      { group: "外观样式", name: "glassOpacity", label: "透明度", type: "text", value: robesValue("glassOpacity"), description: "0-1 之间" },
      { group: "外观样式", name: "borderRadius", label: "圆角大小", type: "select", value: robesValue("borderRadius"), options: [
        { value: "small", label: "小 (8px)" }, { value: "medium", label: "中 (14px)" }, { value: "large", label: "大 (20px)" },
      ] },
      { group: "外观样式", name: "cardStyle", label: "卡片风格", type: "select", value: robesValue("cardStyle"), options: [
        { value: "social", label: "社交风格" }, { value: "simple", label: "简约风格" },
      ] },
      { group: "布局导航", name: "topbarHeight", label: "顶栏高度", type: "select", value: robesValue("topbarHeight"), options: [
        { value: "compact", label: "紧凑" }, { value: "standard", label: "标准" }, { value: "loose", label: "宽松" },
      ] },
      { group: "布局导航", name: "sidebarWidth", label: "侧边栏宽度", type: "text", value: robesValue("sidebarWidth"), description: "单位 px" },
      { group: "布局导航", name: "showSidebarCategories", label: "侧边栏分类", type: "select", value: robesValue("showSidebarCategories"), options: yesNo },
      { group: "布局导航", name: "showSidebarTags", label: "侧边栏标签", type: "select", value: robesValue("showSidebarTags"), options: yesNo },
      { group: "布局导航", name: "enablePostNav", label: "上下篇导航", type: "select", value: robesValue("enablePostNav"), options: yesNo },
      { group: "功能开关", name: "enablePJAX", label: "PJAX 无刷新", type: "select", value: robesValue("enablePJAX"), options: yesNo },
      { group: "功能开关", name: "enableLightbox", label: "图片灯箱", type: "select", value: robesValue("enableLightbox"), options: yesNo },
      { group: "功能开关", name: "enableHitokoto", label: "首页一言", type: "select", value: robesValue("enableHitokoto"), options: yesNo },
      { group: "功能开关", name: "enableSortTabs", label: "排序切换", type: "select", value: robesValue("enableSortTabs"), options: yesNo },
      { group: "功能开关", name: "enableTOC", label: "文章目录", type: "select", value: robesValue("enableTOC"), options: yesNo },
      { group: "功能开关", name: "showImageCount", label: "首页图片数量", type: "select", value: robesValue("showImageCount"), options: [
        { value: "9", label: "最多 9 张" }, { value: "6", label: "最多 6 张" },
        { value: "4", label: "最多 4 张" }, { value: "0", label: "不限制" },
      ] },
      { group: "功能开关", name: "stickyPostIds", label: "置顶文章 ID", type: "text", value: robesValue("stickyPostIds") },
      { group: "自定义", name: "customCSS", label: "自定义 CSS", type: "textarea", value: robesValue("customCSS") },
      { group: "自定义", name: "customJS", label: "自定义 JS", type: "textarea", value: robesValue("customJS") },
    );
  } else if (theme !== "classic-22") {
    fields.push({
      name: "sidebarBlock",
      label: "侧边栏", type: "checkbox", value: Array.isArray(config.sidebarBlock) ? (config.sidebarBlock as string[]).join(",") : "",
      options: [
        { value: "ShowRecentPosts", label: "最新文章" }, { value: "ShowRecentComments", label: "最近回复" },
        { value: "ShowCategory", label: "分类" }, { value: "ShowArchive", label: "归档" }, { value: "ShowOther", label: "其它" },
      ],
    });
  }
  c.header("Cache-Control", "no-store");
  return c.html(renderOptionsPage({
    csrfToken: csrf, screenName: auth.screenName, siteTitle: site.options.getString("title", "Hello World"), active: "manage",
    action: "/action/options-theme", fields,
    tabs: [
      { label: "可以使用的外观", href: "/admin/themes.php", current: false },
      { label: "设置外观", href: "/admin/options-theme.php", current: true },
    ],
  }));
}

async function optionsThemeAction(c: AppContext, site: SiteContext): Promise<Response> {
  const auth = await requireAdmin(c, site);
  if (auth instanceof Response) return auth;
  const verified = await verifyActionToken(c, site, auth.token);
  if (verified instanceof Response) return verified;
  const form = verified.form;
  const theme = site.options.getString("theme", "default");
  const existing = site.options.get<Record<string, unknown>>(`theme:${theme}`) ?? {};
  const patch: Record<string, unknown> = { ...existing };
  patch.logoUrl = (form.logoUrl?.[0] ?? "").trim();
  const color = form.colorSchema?.[0] ?? "";
  patch.colorSchema = color ? color : null;
  if (theme === "robes") {
    for (const key of Object.keys(ROBES_OPTION_DEFAULTS) as Array<keyof typeof ROBES_OPTION_DEFAULTS>) {
      patch[key] = (form[key]?.[0] ?? ROBES_OPTION_DEFAULTS[key]).trim();
    }
  } else if (theme !== "classic-22") {
    patch.sidebarBlock = form["sidebarBlock[]"] ?? [];
  }
  site.options.setMany({ [`theme:${theme}`]: patch });
  site.options.save();
  return redirectBack(c, "/admin/options-theme.php");
}
