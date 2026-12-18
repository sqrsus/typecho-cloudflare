import { getCookie, setCookie } from "hono/cookie";
import type { Context, Hono } from "hono";
import { ensureSeedCsrfToken } from "../auth/csrf";
import { getAuthenticatedUser } from "../auth/session";
import type { CommentRecord } from "../db/comments";
import type { ContentRecord } from "../db/contents";
import type { Env } from "../env";
import { readFormValues } from "../lib/form";
import { buildPagination } from "../lib/pagination";
import {
  adminName,
  attachRobesViews,
  incrementRobesViews,
  isHidden,
  isRobesTheme,
  postView,
  robesCounters,
  themeBaseData,
  updateRobesLikes,
} from "../lib/theme-data";
import { createUrls, formatDate, isoDate } from "../lib/view";
import type { SiteContext } from "../site-context";
import {
  renderArchivePage,
  renderSinglePage,
  renderNotFoundPage,
  type ThemeArchiveData,
  type ThemeCommentView,
  type ThemeSingleData,
  type ThemePagination,
} from "../templates/theme";
import { renderClassicArchive, renderClassicNotFound, renderClassicSingle } from "../templates/classic";
import { renderRobesArchive, renderRobesNotFound, renderRobesSingle } from "../templates/robes";

function activeTheme(site: SiteContext): "default" | "classic-22" | "robes" {
  const theme = site.options.getString("theme", "default");
  return theme === "classic-22" || theme === "robes" ? theme : "default";
}

async function renderArchiveHtml(data: ThemeArchiveData, site: SiteContext, route: string): Promise<string> {
  const theme = activeTheme(site);
  const raw = theme === "robes"
    ? renderRobesArchive(data)
    : theme === "classic-22"
      ? renderClassicArchive(data, data.theme.colorSchema)
      : renderArchivePage(data);
  const before = await site.hooks.applyFilters("render.before", { route, html: raw });
  return site.hooks.applyFilters("render.after", before.html);
}

async function renderSingleHtml(data: ThemeSingleData, site: SiteContext, route: string): Promise<string> {
  const theme = activeTheme(site);
  const raw = theme === "robes"
    ? renderRobesSingle(data)
    : theme === "classic-22"
      ? renderClassicSingle(data, data.theme.colorSchema)
      : renderSinglePage(data);
  const before = await site.hooks.applyFilters("render.before", { route, html: raw });
  return site.hooks.applyFilters("render.after", before.html);
}

function renderNotFoundHtml(data: Awaited<ReturnType<typeof themeBaseData>>, site: SiteContext): string {
  if (activeTheme(site) === "robes") {
    return renderRobesNotFound(data);
  }
  if (activeTheme(site) === "classic-22") {
    const archive: ThemeArchiveData = {
      ...data,
      archive: { title: "页面没找到", description: data.site.description, type: "404", url: data.urls.site, feedUrl: data.urls.feed },
      posts: [],
      pagination: { current: 1, total: 0, items: [] },
    };
    return renderClassicNotFound(archive, data.theme.colorSchema);
  }
  return renderNotFoundPage(data);
}

function parsePage(value: string | undefined): number | null {
  if (!value || !/^\d{1,6}$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return parsed >= 1 && parsed <= 100000 ? parsed : null;
}

async function notFound(c: Context<{ Bindings: Env }>, site: SiteContext): Promise<Response> {
  c.header("Cache-Control", "no-store");
  return c.html(renderNotFoundHtml(await themeBaseData(c, site), site), 404);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function decodeCookie(value: string | undefined): string {
  if (!value) return "";
  try { return decodeURIComponent(value); } catch { return value; }
}

function attachmentMeta(row: ContentRecord): { path: string; type: string; mime: string } {
  try {
    const meta = JSON.parse(row.text) as { path?: string; type?: string; mime?: string };
    return { path: meta.path ?? "", type: meta.type ?? "", mime: meta.mime ?? "" };
  } catch {
    return { path: "", type: "", mime: "" };
  }
}

function passwordForm(cid: number, permalink: string, token: string): string {
  return `<form class="protected" action="${escapeHtml(permalink)}?_=${escapeHtml(token)}" method="post"><p class="word">请输入密码访问</p><p><input type="password" class="text" name="protectPassword" /><input type="hidden" name="protectCID" value="${cid}" /><input type="submit" class="submit" value="提交" /></p></form>`;
}

function threadedComments(rows: CommentRecord[], data: Awaited<ReturnType<typeof themeBaseData>>, site: SiteContext): ThemeCommentView[] {
  const byParent = new Map<number, CommentRecord[]>();
for (const row of rows) {
    const list = byParent.get(row.parent) ?? [];
    list.push(row);
    byParent.set(row.parent, list);
  }
  const maxLevels = site.options.getNumber("commentsMaxNestingLevels", 5);
  const build = (parent: number, levels: number): ThemeCommentView[] =>
    (byParent.get(parent) ?? []).map((row) => ({
      coid: row.coid,
      author: row.author || "访客",
      authorUrl: row.url || "",
      textHtml: row.text,
      permalink: `${data.urls.post(row.cid)}#comment-${row.coid}`,
      iso: isoDate(row.created, data.site.timezone),
      date: formatDate(row.created, site.options.getString("commentDateFormat", "F jS, Y \\a\\t h:i a"), data.site.timezone),
      status: row.status,
      theId: `comment-${row.coid}`,
      parent: row.parent,
      levels,
      children: build(row.coid, Math.min(levels + 1, maxLevels - 1)),
    }));
  return build(0, 0);
}

/** Robes' like button posts `likeup=<cid>&action=do|undo` to the current URL. */
async function robesLikeAction(c: Context<{ Bindings: Env }>, site: SiteContext): Promise<Response> {
  if (!isRobesTheme(site)) return c.notFound();
  const form = await readFormValues(c);
  const cid = Number.parseInt(form.likeup?.[0] ?? "", 10);
  const action = form.action?.[0] === "undo" ? "undo" : form.action?.[0] === "do" ? "do" : null;
  if (!Number.isSafeInteger(cid) || cid <= 0 || !action) return c.json({ likes: 0 }, 400);
  const row = site.contents.findById(cid);
  if (!row || (row.type !== "post" && row.type !== "page")) return c.json({ likes: 0 }, 404);
  const likes = updateRobesLikes(site, cid, action);
  setCookie(c, `like_${cid}`, action === "do" ? "1" : "0", { path: "/", maxAge: 365 * 24 * 60 * 60, sameSite: "Lax" });
  c.header("Cache-Control", "no-store");
  return c.json({ likes });
}

/** Static-asset fallback for Robes' friend-link status probe. */
async function robesLinkCheckAction(c: Context<{ Bindings: Env }>, site: SiteContext): Promise<Response> {
  if (!isRobesTheme(site)) return c.notFound();
  const form = await readFormValues(c);
  const urls = form["urls[]"] ?? [];
  const result: Record<string, { ok: boolean }> = {};
  for (const url of urls.slice(0, 50)) {
    if (!/^https?:\/\//i.test(url)) {
      result[url] = { ok: false };
      continue;
    }
    try {
      const response = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(5000) });
      result[url] = { ok: response.ok || response.status < 400 };
    } catch {
      result[url] = { ok: false };
    }
  }
  c.header("Cache-Control", "no-store");
  return c.json(result);
}

function siteUrls(c: Context<{ Bindings: Env }>, site: SiteContext): ReturnType<typeof createUrls> {
  const base = (site.options.getString("siteUrl") || c.env.SITE_URL || new URL(c.req.url).origin).replace(/\/+$/, "");
  return createUrls(base, c.env.MEDIA_PUBLIC_URL);
}

type ArchiveKind = "index" | "category" | "tag" | "author" | "search" | "date";

interface ArchiveQuery {
  kind: ArchiveKind;
  slug?: string;
  mid?: number;
  uid?: number;
  keywords?: string;
  year?: number;
  month?: number;
  day?: number;
}

async function renderIndex(c: Context<{ Bindings: Env }>, site: SiteContext, page: number, pageUrl: (page: number) => string): Promise<Response> {
  const data = await themeBaseData(c, site);
  const viewer = await getAuthenticatedUser(c, site.users);
 const pageSize = Math.max(1, site.options.getNumber("pageSize", 5));
  const total = site.contents.countPublishedPosts();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) return notFound(c, site);
  const rows = site.contents.listPublishedPosts(pageSize, (page - 1) * pageSize);
  const categories = site.contents.listCategoriesForContents(rows.map((row) => row.cid));
  const tags = site.metas.listRefsForContents(rows.map((row) => row.cid), "tag");
  const posts = rows.map((row) => postView(row, data, site, Object.fromEntries(categories), Object.fromEntries(tags)));
  if (isRobesTheme(site)) attachRobesViews(site, posts);
  data.archiveIsIndex = true;
  const archive: ThemeArchiveData = {
    ...data,
    archive: { title: data.site.title, description: data.site.description, type: "index", url: data.urls.site, feedUrl: data.urls.feed },
    posts,
    pagination: {
      current: page,
      total: totalPages,
      items: Array.from({ length: totalPages }, (_, index) => index + 1)
        .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 3)
        .map((n) => ({ page: n, href: pageUrl(n), current: n === page })),
      prev: page > 1 ? pageUrl(page - 1) : undefined,
      next: page < totalPages ? pageUrl(page + 1) : undefined,
    },
  };
  // Robes renders per-viewer state (view counters / like state); never cache it
  // in the shared shell cache, otherwise theme switches serve stale HTML.
  c.header("Cache-Control", viewer || isRobesTheme(site) ? "private, no-store" : "public, max-age=60, s-maxage=60");
  return c.html(await renderArchiveHtml(archive, site, `archive:${archive.archive.type}`));
}

async function categoryRoute(c: Context<{ Bindings: Env }>, site: SiteContext, page: number): Promise<Response> {
  const slug = decodeURIComponent(c.req.param("slug") ?? "");
 const meta = site.metas.findBySlug("category", slug);
  if (!meta) return notFound(c, site);
  return renderArchive(c, site, "category", meta.name, { kind: "category", mid: meta.mid, slug }, page);
}

async function tagRoute(c: Context<{ Bindings: Env }>, site: SiteContext, page: number): Promise<Response> {
 const slug = decodeURIComponent(c.req.param("slug") ?? "");
 const meta = site.metas.findBySlug("tag", slug);
  if (!meta) return notFound(c, site);
  return renderArchive(c, site, "tag", meta.name, { kind: "tag", mid: meta.mid, slug }, page);
}

async function authorRoute(c: Context<{ Bindings: Env }>, site: SiteContext, page: number): Promise<Response> {
 const uid = Number.parseInt(c.req.param("uid") ?? "", 10);
 const user = site.users.findByUid(uid);
  if (!user) return notFound(c, site);
  return renderArchive(c, site, "author", user.screenName || user.name, { kind: "author", uid }, page);
}

async function searchRoute(c: Context<{ Bindings: Env }>, site: SiteContext, page: number): Promise<Response> {
  const keywords = decodeURIComponent(c.req.param("keywords") ?? "").trim();
  if (!keywords) return notFound(c, site);
  return renderArchive(c, site, "search", keywords, { kind: "search", keywords }, page);
}

async function dateRoute(c: Context<{ Bindings: Env }>, site: SiteContext, page: number): Promise<Response> {
  const year = Number.parseInt(c.req.param("year") ?? "", 10);
  const month = parsePage(c.req.param("month")) ?? undefined;
  const day = parsePage(c.req.param("day")) ?? undefined;
  if (!Number.isSafeInteger(year)) return notFound(c, site);
  return renderArchive(c, site, "date", `${year}${month ? `-${month}` : ""}`, { kind: "date", year, month, day }, page);
}

async function renderArchive(
  c: Context<{ Bindings: Env }>,
  site: SiteContext,
  kind: ArchiveKind,
  title: string,
  query: ArchiveQuery,
  page: number,
): Promise<Response> {
  const data = await themeBaseData(c, site);
  const viewer = await getAuthenticatedUser(c, site.users);
 const pageSize = Math.max(1, site.options.getNumber("pageSize", 5));
  const urls = siteUrls(c, site);
  const timezone = data.site.timezone;
  const fetchRows = (limit: number, offset: number) => {
    switch (query.kind) {
      case "category": return site.contents.listPostsByMeta(query.mid!, limit, offset, timezone);
      case "tag": return site.contents.listPostsByMeta(query.mid!, limit, offset, timezone);
      case "author": return site.contents.listPostsByAuthor(query.uid!, limit, offset, timezone);
      case "search": return site.contents.searchPosts(query.keywords!, limit, offset, timezone);
      case "date": return site.contents.listPostsByDate(query.year!, query.month ?? undefined, query.day ?? undefined, timezone, limit, offset, timezone);
      default: return site.contents.listPublishedPosts(limit, offset, timezone);
    }
  };
  const fetchCount = () => {
    switch (query.kind) {
      case "category":
      case "tag": return site.contents.countPostsByMeta(query.mid!, timezone);
      case "author": return site.contents.countPostsByAuthor(query.uid!, timezone);
      case "search": return site.contents.countSearchPosts(query.keywords!, timezone);
      case "date": return site.contents.countPostsByDate(query.year!, query.month ?? undefined, query.day ?? undefined, timezone, timezone);
      default: return site.contents.countPublishedPosts(timezone);
    }
  };
  const pageUrl = (n: number) => {
    return query.kind === "category" ? urls.category(query.slug!, n)
      : query.kind === "tag" ? urls.tag(query.slug!, n)
      : query.kind === "author" ? urls.author(query.uid!, n)
      : query.kind === "search" ? urls.search(query.keywords!, n)
      : query.kind === "date" ? urls.date(query.year!, query.month, query.day, n)
      : urls.pageN(n);
  };
  const total = fetchCount();
 const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) return notFound(c, site);
 const rows = fetchRows(pageSize, (page - 1) * pageSize);
 const categories = site.contents.listCategoriesForContents(rows.map((row) => row.cid));
 const tags = site.metas.listRefsForContents(rows.map((row) => row.cid), "tag");
 const posts = rows.map((row) => postView(row, data, site, Object.fromEntries(categories), Object.fromEntries(tags)));
  if (isRobesTheme(site)) attachRobesViews(site, posts);
  data.archiveIsIndex = false;
 const feedUrl = urls.feed;
 const archive: ThemeArchiveData = {
    ...data,
    archive: { title, description: data.site.description, type: query.kind, url: pageUrl(1), feedUrl },
    posts,
    pagination: {
      current: page,
      total: totalPages,
      items: Array.from({ length: totalPages }, (_, index) => index + 1)
        .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 3)
        .map((n) => ({ page: n, href: pageUrl(n), current: n === page })),
      prev: page > 1 ? pageUrl(page - 1) : undefined,
      next: page < totalPages ? pageUrl(page + 1) : undefined,
    },
  };
  // Robes renders per-viewer state (view counters / like state); never cache it
  // in the shared shell cache, otherwise theme switches serve stale HTML.
  c.header("Cache-Control", viewer || isRobesTheme(site) ? "private, no-store" : "public, max-age=60, s-maxage=60");
  return c.html(await renderArchiveHtml(archive, site, `archive:${archive.archive.type}`));
}

export function registerPublicRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.get("/", async (c) => {
    if (!site.options.getBoolean("installed")) return c.redirect("/install", 302);
    const urls = siteUrls(c, site);
    return renderIndex(c, site, 1, (pg) => (pg <= 1 ? urls.site : urls.pageN(pg)));
  });

  app.post("/", async (c) => {
    if (!site.options.getBoolean("installed")) return c.redirect("/install", 302);
    const form = await readFormValues(c);
    const keyword = (form.s?.[0] ?? "").trim();
    if (!keyword) return c.redirect("/", 302);
    return c.redirect(`/search/${encodeURIComponent(keyword)}/`, 302);
  });

 app.get("/archives/:cid/", async (c) => {
    const cid = Number.parseInt(c.req.param("cid"), 10);
    if (!Number.isSafeInteger(cid) || cid <= 0) return notFound(c, site);
    return renderSingle(c, site, cid, "post");
  });

 app.get("/:slug.html", async (c) => {
    const row = site.contents.findPageBySlug(decodeURIComponent(c.req.param("slug") ?? ""));
    if (!row) return notFound(c, site);
    return renderSingle(c, site, row.cid, "page");
  });

 app.get("/attachment/:cid/", async (c) => {
    const cid = Number.parseInt(c.req.param("cid"), 10);
    if (!Number.isSafeInteger(cid) || cid <= 0) return notFound(c, site);
    return renderSingle(c, site, cid, "attachment");
  });

 app.get("/page/:page/", async (c) => {
    const page = parsePage(c.req.param("page")) ?? 1;
    const urls = siteUrls(c, site);
    return renderIndex(c, site, page, (pg) => (pg <= 1 ? urls.site : urls.pageN(pg)));
  });

 app.get("/category/:slug/", async (c) => categoryRoute(c, site, 1));
 app.get("/category/:slug/page/:page/", async (c) => categoryRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/tag/:slug/", async (c) => tagRoute(c, site, 1));
 app.get("/tag/:slug/page/:page/", async (c) => tagRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/author/:uid/", async (c) => authorRoute(c, site, 1));
 app.get("/author/:uid/page/:page/", async (c) => authorRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/search/:keywords/", async (c) => searchRoute(c, site, 1));
 app.get("/search/:keywords/page/:page/", async (c) => searchRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/:year(\\d{4})/", async (c) => dateRoute(c, site, 1));
 app.get("/:year(\\d{4})/page/:page/", async (c) => dateRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/:year(\\d{4})/:month(\\d{2})/", async (c) => dateRoute(c, site, 1));
 app.get("/:year(\\d{4})/:month(\\d{2})/page/:page/", async (c) => dateRoute(c, site, parsePage(c.req.param("page")) ?? 1));
 app.get("/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/", async (c) => dateRoute(c, site, 1));
 app.get("/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/page/:page/", async (c) => dateRoute(c, site, parsePage(c.req.param("page")) ?? 1));

 app.get("/feed", (c) => c.redirect("/feed/", 302));

 // Robes theme interactive endpoints. These are additive: they are inert unless
 // the Robes theme is active, so default/classic-22 behaviour is unchanged.
 app.post("/archives/:cid/", (c) => robesLikeAction(c, site));
 app.post("/:slug.html", (c) => robesLikeAction(c, site));
 app.post("/usr/themes/robes/api-link-check.php", (c) => robesLinkCheckAction(c, site));
}

async function renderSingle(
  c: Context<{ Bindings: Env }>,
 site: SiteContext,
  cid: number,
  kind: "post" | "page" | "attachment" = "post",
): Promise<Response> {
  const row = kind === "attachment" ? site.contents.findAttachment(cid) : site.contents.findViewableById(cid);
  if (!row || row.type !== kind) return notFound(c, site);
  const data = await themeBaseData(c, site);
 const user = await getAuthenticatedUser(c, site.users);
 const viewerUid = user?.uid ?? 0;
  const cookiePassword = getCookie(c, `protectPassword_${cid}`) ?? "";
  const hidden = isHidden(row, site, cookiePassword, viewerUid);
  const categories = site.metas.listRefsForContents([cid], "category");
  const tags = site.metas.listRefsForContents([cid], "tag");
  const permalink = kind === "attachment" ? data.urls.attachment(cid) : data.urls.post(cid);
  const csrf = await ensureSeedCsrfToken(c);
  const robes = isRobesTheme(site);
  const viewedCookie = `robes_views_${cid}`;
  const likedCids = new Set<number>();
  let robersCounters = { views: 0, likes: 0 };
  if (robes) {
    const cookieHead = c.req.header("Cookie") ?? "";
    for (const part of cookieHead.split(";")) {
      const [rawKey, rawValue] = part.trim().split("=");
      if (rawKey?.startsWith("like_") && rawValue === "1") {
        const likedCid = Number.parseInt(rawKey.slice(5), 10);
        if (Number.isSafeInteger(likedCid) && likedCid > 0) likedCids.add(likedCid);
      }
    }
    const alreadyViewed = getCookie(c, viewedCookie) === "1";
    if (!hidden) {
      const views = incrementRobesViews(site, cid, alreadyViewed);
      if (!alreadyViewed) {
        setCookie(c, viewedCookie, "1", { path: "/", maxAge: 300, sameSite: "Lax" });
      }
      robersCounters = { views, likes: robesCounters(site, cid).likes };
    }
  }
  const post = {
    cid,
    title: hidden ? "此内容被密码保护" : row.title,
    permalink,
    iso: isoDate(row.created, data.site.timezone),
    date: formatDate(row.created, site.options.getString("postDateFormat", "Y-m-d"), data.site.timezone),
    authorId: row.authorId,
    authorName: adminName(site),
    categories: kind === "post" ? (categories.get(cid) ?? []) : [],
    tags: kind === "post" ? (tags.get(cid) ?? []) : [],
    commentsNum: row.commentsNum,
    bodyHtml: hidden ? passwordForm(cid, permalink, csrf) : row.rendered,
    excerptHtml: row.excerpt,
    hasMore: false,
    isHidden: hidden,
    views: robes ? robersCounters.views : undefined,
    likes: robes ? robersCounters.likes : undefined,
  };
  const tagsHtml = (tags.get(cid) ?? [])
    .map((tag) => `<a href="${escapeHtml(data.urls.tag(tag.slug))}" rel="tag">${escapeHtml(tag.name)}</a>`)
    .join(", ");
  let comments: ThemeCommentView[] = [];
  let commentTotal = 0;
  let commentPagination: ThemePagination | null = null;
  const replyTo = Number.parseInt(c.req.query("replyTo") ?? "", 10) || 0;
  const remember = {
    author: decodeCookie(getCookie(c, "__typecho_remember_author")),
    mail: decodeCookie(getCookie(c, "__typecho_remember_mail")),
    url: decodeCookie(getCookie(c, "__typecho_remember_url")),
    text: "",
  };
  if (kind !== "attachment") {
    const all = site.comments.listApprovedForContent(cid);
    commentTotal = all.length;
    const pageSize = Math.max(1, site.options.getNumber("commentsPageSize", 20));
    const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
    const pageNumber = parsePage(c.req.param("commentPage")) ?? totalPages;
    comments = threadedComments(all.slice((pageNumber - 1) * pageSize, pageNumber * pageSize), data, site);
    const box = buildPagination(pageNumber, totalPages);
    commentPagination = {
      current: pageNumber,
      total: totalPages,
      items: box.items.map((page) => ({
        page,
        href: `${data.urls.commentPage(permalink, page)}#comments`,
        current: page === pageNumber,
      })),
      prev: box.prev ? `${data.urls.commentPage(permalink, box.prev)}#comments` : undefined,
      next: box.next ? `${data.urls.commentPage(permalink, box.next)}#comments` : undefined,
    };
  }
  const adjacent = kind === "post" ? site.contents.findAdjacentPosts(cid, row.created) : {};
  const attachment = kind === "attachment" ? attachmentMeta(row) : undefined;
  const single: ThemeSingleData = {
    ...data,
    isNotFound: false,
    post,
    kind,
    tagsHtml,
    comments,
    commentTotal,
    commentPagination,
    commentForm: {
      action: `${permalink}comment`,
      token: csrf,
      respondId: `respond-comment-${cid}`,
      allowComment: row.allowComment === "1" && !hidden,
      requireMail: site.options.getBoolean("commentsRequireMail", true) && !user,
      requireUrl: site.options.getBoolean("commentsRequireUrl", false) && !user,
      remember,
      user: user ? { screenName: user.screenName || user.name, profileUrl: `${data.urls.admin}profile.php`, logoutUrl: data.urls.logout } : null,
      replyTo,
    },
    prev: adjacent.older ? { title: adjacent.older.title, permalink: data.urls.post(adjacent.older.cid) } : undefined,
    next: adjacent.newer ? { title: adjacent.newer.title, permalink: data.urls.post(adjacent.newer.cid) } : undefined,
    attachmentUrl: attachment ? data.urls.upload(attachment.path) : undefined,
    attachmentIsImage: attachment ? /^(jpg|jpeg|png|gif|webp|bmp|avif)$/i.test(attachment.type) : false,
    likedCids: robes ? likedCids : undefined,
  };
  // Robes increments per-view counters during rendering, so those pages must
  // bypass the shared Cache API to keep counts consistent with the PHP theme.
  c.header("Cache-Control", user || robes ? "private, no-store" : "public, max-age=60, s-maxage=60");
  return c.html(await renderSingleHtml(single, site, `single:${single.kind}`));
}
