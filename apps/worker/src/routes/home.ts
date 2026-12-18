import type { Context, Hono } from "hono";
import { getAuthenticatedUser } from "../auth/session";
import type { Env } from "../env";
import { createUrls, formatDate, isoDate } from "../lib/view";
import type { SiteContext } from "../site-context";
import { renderHomePage, type HomePostView } from "../templates/home";
import { renderNotFound } from "../templates/admin-login";

function parsePageNumber(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,6}$/.test(raw)) return null;
  const page = Number.parseInt(raw, 10);
  return page >= 1 && page <= 100_000 ? page : null;
}

export function registerHomeRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  const homeHandler = async (c: Context<{ Bindings: Env }>, page: number): Promise<Response> => {
    if (!site.options.getBoolean("installed")) {
      return c.redirect("/install", 302);
    }

    const timezone = site.options.getNumber("timezone", 28800);
    const canonicalSiteUrl =
      site.options.getString("siteUrl") || (c.env.SITE_URL ?? new URL(c.req.url).origin);
    const urls = createUrls(canonicalSiteUrl, c.env.MEDIA_PUBLIC_URL);
    const pageSize = Math.max(1, site.options.getNumber("pageSize", 5));
    const totalPosts = site.contents.countPublishedPosts();
    const totalPages = Math.max(1, Math.ceil(totalPosts / pageSize));
    if (page > totalPages) {
      return c.html(renderNotFound(), 404);
    }

    const posts = site.contents.listPublishedPosts(pageSize, (page - 1) * pageSize);
    const categoriesByCid = site.contents.listCategoriesForContents(posts.map((post) => post.cid));
    const admin = site.users.findFirstAdmin();
    const authorName = admin?.screenName || admin?.name || "admin";
    const postDateFormat = site.options.getString("postDateFormat", "Y-m-d");
    const user = await getAuthenticatedUser(c, site.users);

    const postViews: HomePostView[] = posts.map((post) => ({
      cid: post.cid,
      title: post.title,
      permalink: urls.post(post.cid),
      iso: isoDate(post.created, timezone),
      date: formatDate(post.created, postDateFormat, timezone),
      authorId: post.authorId,
      authorName,
      categories: categoriesByCid.get(post.cid) ?? [],
      commentsNum: post.commentsNum,
      bodyHtml: post.excerpt || post.rendered,
      tags: [],
    }));

    const themeConfig = site.options.get<Record<string, unknown>>("theme:default") ?? {};
    const themeLogo = typeof themeConfig.logoUrl === "string" ? themeConfig.logoUrl : "";
    const sidebarBlock = Array.isArray(themeConfig.sidebarBlock)
      ? themeConfig.sidebarBlock.filter((value): value is string => typeof value === "string")
      : [];

    const html = renderHomePage({
      urls,
      site: {
        title: site.options.getString("title", "Hello World"),
        description: site.options.getString("description", ""),
        charset: site.options.getString("charset", "UTF-8"),
        generator: site.options.getString("generator", "Typecho 1.3.1-rc"),
        timezone,
      },
      theme: { logoUrl: themeLogo, sidebarBlock },
      pages: site.contents.listPublishedPages().map((pageItem) => ({
        title: pageItem.title,
        slug: pageItem.slug,
        permalink: urls.page(pageItem.slug),
      })),
      posts: postViews,
      totalPosts,
      pageSize,
      currentPage: page,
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
      archives: site.contents.listMonthlyArchives(timezone),
      user: user ? { screenName: user.screenName || user.name } : null,
    });

    const cacheControl = user ? "private, no-store" : "public, max-age=60, s-maxage=60";
    c.header("Cache-Control", cacheControl);
    return c.html(html);
  };

  app.get("/", (c) => homeHandler(c, 1));
  app.get("/blog/", (c) => homeHandler(c, 1));
  app.get("/page/:page/", (c) => {
    const page = parsePageNumber(c.req.param("page"));
    return page ? homeHandler(c, page) : c.html(renderNotFound(), 404);
  });
  app.get("/blog/page/:page/", (c) => {
    const page = parsePageNumber(c.req.param("page"));
    return page ? homeHandler(c, page) : c.html(renderNotFound(), 404);
  });
}
