import type { Context } from "hono";
import { getAuthenticatedUser } from "../auth/session";
import type { CommentRecord } from "../db/comments";
import type { ContentRecord } from "../db/contents";
import type { Env } from "../env";
import type { SiteContext } from "../site-context";
import type {
  ThemeBaseData,
  ThemePagination,
} from "../templates/theme";
import { type ThemePostView, type ThemeUrls } from "../templates/theme";
import { createUrls, formatDate, isoDate } from "./view";

export function canonicalSiteUrl(c: Context<{ Bindings: Env }>, site: SiteContext): string {
  return (site.options.getString("siteUrl") || c.env.SITE_URL || new URL(c.req.url).origin).replace(/\/+$/, "");
}

export function siteUrls(c: Context<{ Bindings: Env }>, site: SiteContext): ThemeUrls {
  return createUrls(canonicalSiteUrl(c, site), c.env.MEDIA_PUBLIC_URL) as ThemeUrls;
}

export function timezoneOf(site: SiteContext): number {
  return site.options.getNumber("timezone", 28800);
}

export async function themeBaseData(c: Context<{ Bindings: Env }>, site: SiteContext): Promise<ThemeBaseData> {
  const urls = siteUrls(c, site);
  const timezone = timezoneOf(site);
  const user = await getAuthenticatedUser(c, site.users);
  const activeTheme = site.options.getString("theme", "default");
  const themeConfig = site.options.get<Record<string, unknown>>(`theme:${activeTheme}`) ?? {};
  const logoUrl = typeof themeConfig.logoUrl === "string" ? themeConfig.logoUrl : "";
  const blocks = Array.isArray(themeConfig.sidebarBlock)
    ? themeConfig.sidebarBlock.filter((value): value is string => typeof value === "string")
    : [];
  const colorSchema = typeof themeConfig.colorSchema === "string" ? themeConfig.colorSchema : null;
  // Robes stores its settings directly under `theme:robes` (the PHP theme's
  // option names are used verbatim); other themes may nest under `robes`.
  const robes = activeTheme === "robes"
    ? themeConfig
    : themeConfig.robes && typeof themeConfig.robes === "object"
      ? (themeConfig.robes as Record<string, unknown>)
      : undefined;
  return {
    urls,
    site: {
      title: site.options.getString("title", "Hello World"),
      description: site.options.getString("description", ""),
      charset: site.options.getString("charset", "UTF-8"),
      generator: site.options.getString("generator", "Typecho 1.3.1-rc"),
      timezone,
    },
    theme: { logoUrl, sidebarBlock: blocks, colorSchema, robes },
    pages: site.contents.listPublishedPages().map((page) => ({
      title: page.title,
      slug: page.slug,
      permalink: urls.page(page.slug),
    })),
    recentPosts: site.contents.listRecentPosts(5).map((post) => ({
      cid: post.cid,
      title: post.title,
      permalink: urls.post(post.cid),
    })),
    recentComments: site.contents.listRecentComments(5).map((comment) => ({
      coid: comment.coid,
      cid: comment.cid,
      author: comment.author,
      excerpt: comment.text,
      permalink: `${urls.post(comment.cid)}#comment-${comment.coid}`,
    })),
    categories: site.contents.listCategories(),
    tags: site.metas.listTags().map((tag) => ({ name: tag.name, slug: tag.slug, count: tag.count })),
    archives: site.contents.listMonthlyArchives(timezone),
    user: user ? { screenName: user.screenName || user.name } : null,
    archiveIsIndex: true,
  };
}

/** Whether the Robes theme is currently active. */
export function isRobesTheme(site: SiteContext): boolean {
  return site.options.getString("theme", "default") === "robes";
}

function counterValue(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

/** Read view/like counters stored in the `fields` table (Robes convention). */
export function robesCounters(site: SiteContext, cid: number): { views: number; likes: number } {
  const values = site.fields.values(cid);
  return { views: counterValue(values.views), likes: counterValue(values.likes) };
}

/** Attach view counters to a list of post view models for Robes cards. */
export function attachRobesViews(site: SiteContext, posts: ThemePostView[]): void {
  for (const post of posts) {
    post.views = robesCounters(site, post.cid).views;
  }
}

/** Increment the view counter once per visitor, mirroring incrementPostViews(). */
export function incrementRobesViews(site: SiteContext, cid: number, alreadyViewed: boolean): number {
  const current = robesCounters(site, cid).views;
  if (alreadyViewed) return current;
  const next = current + 1;
  site.fields.set(cid, "views", "str", String(next));
  return next;
}

/** Apply a like/unlike action and return the resulting count. */
export function updateRobesLikes(site: SiteContext, cid: number, action: "do" | "undo"): number {
  const current = robesCounters(site, cid).likes;
  const next = action === "do" ? current + 1 : Math.max(0, current - 1);
  site.fields.set(cid, "likes", "str", String(next));
  return next;
}

export function adminName(site: SiteContext): string {
  const admin = site.users.findFirstAdmin();
  return admin?.screenName || admin?.name || "admin";
}

export function isHidden(row: ContentRecord, site: SiteContext, cookiePassword = "", userUid = 0): boolean {
  return Boolean(row.password && row.password !== cookiePassword && row.authorId !== userUid);
}

export function postView(
  row: ContentRecord,
  data: ThemeBaseData,
  site: SiteContext,
  categories: Record<number, Array<{ name: string; slug: string }>> = {},
  tags: Record<number, Array<{ name: string; slug: string }>> = {},
  hidden = false,
): ThemePostView {
  const timezone = timezoneOf(site);
  const dateFormat = site.options.getString("postDateFormat", "Y-m-d");
  return {
    cid: row.cid,
    title: row.title,
    permalink: data.urls.post(row.cid),
    iso: isoDate(row.created, timezone),
    date: formatDate(row.created, dateFormat, timezone),
    authorId: row.authorId,
    authorName: adminName(site),
    categories: categories[row.cid] ?? [],
    tags: tags[row.cid] ?? [],
    commentsNum: row.commentsNum,
    bodyHtml: row.rendered,
    excerptHtml: row.excerpt,
    hasMore: row.excerpt !== row.rendered,
    isHidden: hidden,
  };
}
export function paginationFor(
  current: number,
  totalItems: number,
  pageSize: number,
  pageUrl: (page: number) => string,
): ThemePagination {
  const total = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const items = Array.from({ length: total }, (_, index) => index + 1).filter(
    (page) => page === 1 || page === total || Math.abs(page - current) <= 3,
  );
  return {
    current,
    total,
    items: items.map((page) => ({ page, href: pageUrl(page), current: page === current })),
    prev: current > 1 ? pageUrl(current - 1) : undefined,
    next: current < total ? pageUrl(current + 1) : undefined,
  };
}
