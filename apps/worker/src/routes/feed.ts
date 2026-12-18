import type { Context, Hono } from "hono";
import type { Env } from "../env";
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

export function registerFeedRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.get("/feed/", async (c: Context<{ Bindings: Env }>) => {
    const comments = new URL(c.req.url).pathname.startsWith("/feed/comments");
    const base = (site.options.getString("siteUrl", "") || new URL(c.req.url).origin).replace(/\/+$/, "");
    const feedUrl = comments ? `${base}/feed/comments/` : `${base}/feed/`;
    const title = site.options.getString("title", "Hello World");
    const subtitle = site.options.getString("description", "");
    const items: string[] = [];
    let lastUpdate = 0;

    if (comments) {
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
            `<guid>${escapeXml(link)}</guid><pubDate>${rfc822(row.created)}</pubDate><description>${cdata(row.text)}</description></item>`,
        );
        lastUpdate = Math.max(lastUpdate, row.created);
      }
    } else {
      const rows = site.contents.listPublishedPosts(20);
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

    const pubDate = rfc822(lastUpdate || Math.floor(Date.now() / 1000));
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
      `<channel>\n<title>${escapeXml(title)}</title>\n<link>${escapeXml(base)}</link>\n` +
      `<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />\n` +
      `<description>${escapeXml(subtitle)}</description>\n<language>zh-CN</language>\n` +
      `<lastBuildDate>${pubDate}</lastBuildDate>\n<pubDate>${pubDate}</pubDate>\n` +
      `<generator>Typecho 1.3.1-rc</generator>\n${items.join("\n")}\n</channel>\n</rss>`;
    c.header("Content-Type", "application/rss+xml; charset=UTF-8");
    c.header("Cache-Control", "public, max-age=60, s-maxage=60");
    return c.body(xml);
  });
}
