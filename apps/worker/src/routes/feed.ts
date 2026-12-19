import type { Context, Hono } from "hono";
import type { ContentRecord } from "../db/contents";
import type { Env } from "../env";
import { renderCommentHtml } from "../lib/comment-text";
import type { SiteContext } from "../site-context";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function cdata(value: string): string {
  return `<![CDATA[${value.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

function rfc822(seconds: number): string {
  const date = new Date(seconds * 1000);
  const day = String(date.getUTCDate()).padStart(2, "0");
  const time = `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}:${String(date.getUTCSeconds()).padStart(2, "0")}`;
  return `${WEEKDAYS[date.getUTCDay()]}, ${day} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} ${time} +0000`;
}

function w3cdtf(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

type FeedKind = { type: "blog" } | { type: "comments" } | { type: "category" | "tag"; slug: string; mid: number; title: string } | { type: "author"; uid: number; title: string } | { type: "search"; keywords: string };

function feedBase(site: SiteContext, c: Context<{ Bindings: Env }>): string {
  return (site.options.getString("siteUrl", "") || new URL(c.req.url).origin).replace(/\/+$/, "");
}

function feedUrlFor(base: string, kind: FeedKind): string {
  switch (kind.type) {
    case "comments": return `${base}/feed/comments/`;
    case "category": return `${base}/category/${encodeURIComponent(kind.slug)}/feed/`;
    case "tag": return `${base}/tag/${encodeURIComponent(kind.slug)}/feed/`;
    case "author": return `${base}/author/${kind.uid}/feed/`;
    case "search": return `${base}/search/${encodeURIComponent(kind.keywords)}/feed/`;
    default: return `${base}/feed/`;
  }
}

function resolveFeedKind(site: SiteContext, c: Context<{ Bindings: Env }>, pathname: string): FeedKind | null {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/feed") return { type: "blog" };
  if (clean === "/feed/comments") return { type: "comments" };
  const category = /^\/category\/([^/]+)\/feed$/.exec(clean);
  if (category) {
    const slug = decodeURIComponent(category[1] ?? "");
    const meta = site.metas.findBySlug("category", slug);
    return meta ? { type: "category", slug, mid: meta.mid, title: meta.name } : null;
  }
  const tag = /^\/tag\/([^/]+)\/feed$/.exec(clean);
  if (tag) {
    const slug = decodeURIComponent(tag[1] ?? "");
    const meta = site.metas.findBySlug("tag", slug);
    return meta ? { type: "tag", slug, mid: meta.mid, title: meta.name } : null;
  }
  const author = /^\/author\/(\d+)\/feed$/.exec(clean);
  if (author) {
    const uid = Number.parseInt(author[1] ?? "", 10);
    const user = site.users.findByUid(uid);
    return user ? { type: "author", uid, title: user.screenName || user.name } : null;
  }
  const search = /^\/search\/([^/]+)\/feed$/.exec(clean);
  if (search) {
    const keywords = decodeURIComponent(search[1] ?? "").trim();
    return keywords ? { type: "search", keywords } : null;
  }
  return null;
}

function feedPosts(site: SiteContext, kind: FeedKind): ContentRecord[] {
  switch (kind.type) {
    case "category":
    case "tag":
      return site.contents.listPostsByMeta(kind.mid, 20, 0);
    case "author":
      return site.contents.listPostsByAuthor(kind.uid, 20, 0);
    case "search":
      return site.contents.searchPosts(kind.keywords, 20, 0);
    default:
      return site.contents.listPublishedPosts(20);
  }
}

function feedTitle(site: SiteContext, kind: FeedKind): string {
  const title = site.options.getString("title", "Hello World");
  switch (kind.type) {
    case "comments": return `${title} - 评论`;
    case "category": return `${title} - 分类 ${kind.title}`;
    case "tag": return `${title} - 标签 ${kind.title}`;
    case "author": return `${title} - ${kind.title}`;
    case "search": return `${title} - 搜索 ${kind.keywords}`;
    default: return title;
  }
}

function feedLink(base: string, kind: FeedKind): string {
  switch (kind.type) {
    case "comments": return `${base}/`;
    case "category": return `${base}/category/${encodeURIComponent(kind.slug)}/`;
    case "tag": return `${base}/tag/${encodeURIComponent(kind.slug)}/`;
    case "author": return `${base}/author/${kind.uid}/`;
    case "search": return `${base}/search/${encodeURIComponent(kind.keywords)}/`;
    default: return `${base}/`;
  }
}

export function registerFeedRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  const feedHandler = (c: Context<{ Bindings: Env }>, kind: FeedKind): Response | Promise<Response> => {
    if (!site.options.getBoolean("installed")) return c.redirect("/install", 302);
    const base = feedBase(site, c);
    const feedUrl = feedUrlFor(base, kind);
    const title = feedTitle(site, kind);
    const subtitle = site.options.getString("description", "");
    const items: string[] = [];
    let lastUpdate = 0;

    if (kind.type === "comments") {
      const rows = site.db.all<{ coid: number; cid: number; created: number; author: string; text: string; title: string }>(
        `SELECT c.coid, c.cid, c.created, c.author, c.text, p.title
           FROM typecho_comments c JOIN typecho_contents p ON p.cid = c.cid
          WHERE c.status = 'approved' AND c.type = 'comment'
          ORDER BY c.created DESC LIMIT 20`,
      );
      for (const row of rows) {
        const link = `${base}/archives/${row.cid}/#comment-${row.coid}`;
        items.push(
          `<item><title>${escapeXml(`${row.author} 发表在 ${row.title}`)}</title><link>${escapeXml(link)}</link>` +
            `<guid>${escapeXml(link)}</guid><pubDate>${rfc822(row.created)}</pubDate><description>${cdata(renderCommentHtml(row.text))}</description></item>`,
        );
        lastUpdate = Math.max(lastUpdate, row.created);
      }
    } else {
      const rows = feedPosts(site, kind);
      for (const row of rows) {
        const link = `${base}/archives/${row.cid}/`;
        const content = site.options.getBoolean("feedFullText", true) ? row.rendered : row.excerpt;
        items.push(
          `<item><title>${escapeXml(row.title)}</title><link>${escapeXml(link)}</link><guid>${escapeXml(link)}</guid>` +
            `<pubDate>${rfc822(row.created)}</pubDate><description>${cdata(row.excerpt)}</description>` +
            `<content:encoded>${cdata(content)}</content:encoded></item>`,
        );
        lastUpdate = Math.max(lastUpdate, row.created);
      }
    }

    const stamp = lastUpdate || Math.floor(Date.now() / 1000);
    const pubDate = rfc822(stamp);
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
      `<channel>\n<title>${escapeXml(title)}</title>\n<link>${escapeXml(feedLink(base, kind))}</link>\n` +
      `<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />\n` +
      `<description>${escapeXml(subtitle)}</description>\n<language>zh-CN</language>\n` +
      `<lastBuildDate>${pubDate}</lastBuildDate>\n<pubDate>${pubDate}</pubDate>\n` +
      `<generator>Typecho 1.3.1-rc</generator>\n${items.join("\n")}\n</channel>\n</rss>`;
    c.header("Content-Type", "application/rss+xml; charset=UTF-8");
    c.header("Cache-Control", "public, max-age=60, s-maxage=60");
    return c.body(xml);
  };

  const atomHandler = (c: Context<{ Bindings: Env }>, kind: FeedKind): Response | Promise<Response> => {
    if (!site.options.getBoolean("installed")) return c.redirect("/install", 302);
    const base = feedBase(site, c);
    const feedUrl = feedUrlFor(base, kind).replace(/\/feed\/$/, "/feed/atom/");
    const title = feedTitle(site, kind);
    const subtitle = site.options.getString("description", "");
    const items: string[] = [];
    let lastUpdate = 0;

    if (kind.type === "comments") {
      const rows = site.db.all<{ coid: number; cid: number; created: number; author: string; text: string; title: string }>(
        `SELECT c.coid, c.cid, c.created, c.author, c.text, p.title
           FROM typecho_comments c JOIN typecho_contents p ON p.cid = c.cid
          WHERE c.status = 'approved' AND c.type = 'comment'
          ORDER BY c.created DESC LIMIT 20`,
      );
      for (const row of rows) {
        const link = `${base}/archives/${row.cid}/#comment-${row.coid}`;
        items.push(
          `<entry>\n<title type="html">${cdata(`${row.author} 发表在 ${row.title}`)}</title>\n` +
            `<link rel="alternate" type="text/html" href="${escapeXml(link)}" />\n<id>${escapeXml(link)}</id>\n` +
            `<updated>${w3cdtf(row.created)}</updated>\n<author><name>${escapeXml(row.author)}</name></author>\n` +
            `<content type="html">${cdata(renderCommentHtml(row.text))}</content>\n</entry>`,
        );
        lastUpdate = Math.max(lastUpdate, row.created);
      }
    } else {
      const rows = feedPosts(site, kind);
      for (const row of rows) {
        const link = `${base}/archives/${row.cid}/`;
        const content = site.options.getBoolean("feedFullText", true) ? row.rendered : row.excerpt;
        items.push(
          `<entry>\n<title type="html">${cdata(row.title)}</title>\n` +
            `<link rel="alternate" type="text/html" href="${escapeXml(link)}" />\n<id>${escapeXml(link)}</id>\n` +
            `<updated>${w3cdtf(row.created)}</updated>\n` +
            `<author><name>${escapeXml(site.users.findFirstAdmin()?.screenName || "admin")}</name></author>\n` +
            `<summary type="html">${cdata(row.excerpt)}</summary>\n<content type="html">${cdata(content)}</content>\n</entry>`,
        );
        lastUpdate = Math.max(lastUpdate, row.created);
      }
    }

    const stamp = lastUpdate || Math.floor(Date.now() / 1000);
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:thr="http://purl.org/syndication/thread/1.0" xml:lang="zh-CN" xml:base="${escapeXml(base)}">\n` +
      `<title type="text">${escapeXml(title)}</title>\n<subtitle type="text">${escapeXml(subtitle)}</subtitle>\n` +
      `<updated>${w3cdtf(stamp)}</updated>\n<generator uri="https://typecho.org/" version="1.3.1-rc">Typecho</generator>\n` +
      `<link rel="alternate" type="text/html" href="${escapeXml(feedLink(base, kind))}" />\n<id>${escapeXml(feedUrl)}</id>\n` +
      `<link rel="self" type="application/atom+xml" href="${escapeXml(feedUrl)}" />\n${items.join("\n")}\n</feed>`;
    c.header("Content-Type", "application/atom+xml; charset=UTF-8");
    c.header("Cache-Control", "public, max-age=60, s-maxage=60");
    return c.body(xml);
  };

  const handle = (c: Context<{ Bindings: Env }>, atom: boolean): Response | Promise<Response> => {
    const pathname = new URL(c.req.url).pathname;
    const normalized = atom ? pathname.replace(/\/atom\/?$/, "/") : pathname;
    const kind = resolveFeedKind(site, c, normalized);
    if (!kind) {
      c.header("Cache-Control", "no-store");
      return c.text("Not Found", 404);
    }
    return atom ? atomHandler(c, kind) : feedHandler(c, kind);
  };

  app.get("/feed/", (c) => handle(c, false));
  app.get("/feed/atom/", (c) => handle(c, true));
  app.get("/feed/comments/", (c) => handle(c, false));
  app.get("/feed/comments/atom/", (c) => handle(c, true));
  app.get("/feed/rss/", (c) => handle(c, false));
  app.get("/category/:slug/feed/", (c) => handle(c, false));
  app.get("/category/:slug/feed/atom/", (c) => handle(c, true));
  app.get("/tag/:slug/feed/", (c) => handle(c, false));
  app.get("/tag/:slug/feed/atom/", (c) => handle(c, true));
  app.get("/author/:uid/feed/", (c) => handle(c, false));
  app.get("/author/:uid/feed/atom/", (c) => handle(c, true));
  app.get("/search/:keywords/feed/", (c) => handle(c, false));
  app.get("/search/:keywords/feed/atom/", (c) => handle(c, true));
}
