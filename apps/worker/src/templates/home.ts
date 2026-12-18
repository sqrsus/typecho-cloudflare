import { escapeHtml, stripHtml } from "@typecho-cloudflare/core";
import type { MonthlyArchiveRecord, RecentCommentRecord } from "../db/contents";
import { formatDate, isoDate, type UrlSet } from "../lib/view";

export interface HomePostView {
  cid: number;
  title: string;
  permalink: string;
  iso: string;
  date: string;
  authorId: number;
  authorName: string;
  categories: Array<{ name: string; slug: string }>;
  commentsNum: number;
  bodyHtml: string;
  tags: Array<{ name: string; slug: string }>;
}

export interface HomeTemplateData {
  urls: UrlSet;
  site: {
    title: string;
    description: string;
    charset: string;
    generator: string;
    timezone: number;
  };
  theme: {
    logoUrl: string;
    sidebarBlock: string[];
  };
  pages: Array<{ title: string; slug: string; permalink: string }>;
  posts: HomePostView[];
  totalPosts: number;
  pageSize: number;
  currentPage: number;
  recentPosts: Array<{ cid: number; title: string; permalink: string }>;
  recentComments: Array<{ coid: number; cid: number; author: string; excerpt: string; permalink: string }>;
  categories: Array<{ mid: number; name: string; slug: string; count: number }>;
  archives: MonthlyArchiveRecord[];
  user: { screenName: string } | null;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function commentCountLabel(count: number): string {
  if (count <= 0) return "暂无评论";
  return `${count} 条评论`;
}

function commentExcerpt(text: string, length: number): string {
  const plain = stripHtml(text).trim();
  const truncated = plain.length > length ? `${plain.slice(0, length)}...` : plain;
  return escapeHtml(truncated);
}

function renderPageNav(data: HomeTemplateData): string {
  const totalPages = Math.ceil(data.totalPosts / data.pageSize);
  if (totalPages <= 1) {
    return "";
  }
  const current = data.currentPage;
  const items: string[] = [];
  if (current > 1) {
    const prevHref = current - 1 <= 1 ? data.urls.site : data.urls.pageN(current - 1);
    items.push(`<li class="prev"><a href="${escapeHtml(prevHref)}">&laquo; 前一页</a></li>`);
  }
  for (let page = 1; page <= totalPages; page += 1) {
    const href = page === 1 ? data.urls.site : data.urls.pageN(page);
    items.push(
      page === current
        ? `<li class="current"><a href="${escapeHtml(href)}">${page}</a></li>`
        : `<li><a href="${escapeHtml(href)}">${page}</a></li>`,
    );
  }
  if (current < totalPages) {
    items.push(`<li class="next"><a href="${escapeHtml(data.urls.pageN(current + 1))}">后一页 &raquo;</a></li>`);
  }
  return `<ol class="page-navigator">${items.join("")}</ol>`;
}

function renderSidebar(data: HomeTemplateData): string {
  const blocks = data.theme.sidebarBlock;
  const sections: string[] = [];

  if (blocks.includes("ShowRecentPosts")) {
    const items = data.recentPosts
      .map((post) => `<li><a href="${escapeHtml(post.permalink)}">${escapeHtml(post.title)}</a></li>`)
      .join("");
    sections.push(`<section class="widget">
            <h3 class="widget-title">最新文章</h3>
            <ul class="widget-list">${items}</ul>
        </section>`);
  }

  if (blocks.includes("ShowRecentComments")) {
    const items = data.recentComments
      .map(
        (comment) =>
          `<li><a href="${escapeHtml(comment.permalink)}">${escapeHtml(comment.author)}</a>: ${comment.excerpt}</li>`,
      )
      .join("");
    sections.push(`<section class="widget">
            <h3 class="widget-title">最近回复</h3>
            <ul class="widget-list">${items}</ul>
        </section>`);
  }

  if (blocks.includes("ShowCategory")) {
    const items = data.categories
      .map(
        (category) =>
          `<li class="category-level-0 category-parent-0"><a href="${escapeHtml(data.urls.category(category.slug))}">${escapeHtml(category.name)}</a></li>`,
      )
      .join("");
    sections.push(`<section class="widget">
            <h3 class="widget-title">分类</h3>
            <ul class="widget-list">${items}</ul>
        </section>`);
  }

  if (blocks.includes("ShowArchive")) {
    const items = data.archives
      .map(
        (archive) =>
          `<li><a href="${escapeHtml(data.urls.archive(archive.year, archive.month))}">${MONTHS[archive.month - 1]} ${archive.year}</a></li>`,
      )
      .join("");
    sections.push(`<section class="widget">
            <h3 class="widget-title">归档</h3>
            <ul class="widget-list">${items}</ul>
        </section>`);
  }

  if (blocks.includes("ShowOther")) {
    const account = data.user
      ? `<li class="last"><a href="${escapeHtml(data.urls.admin)}">进入后台 (${escapeHtml(data.user.screenName)})</a></li>
                <li><a href="${escapeHtml(data.urls.logout)}">退出</a></li>`
      : `<li class="last"><a href="${escapeHtml(data.urls.login)}">登录</a></li>`;
    sections.push(`<section class="widget">
            <h3 class="widget-title">其它</h3>
            <ul class="widget-list">
                ${account}
                <li><a href="${escapeHtml(data.urls.feed)}">文章 RSS</a></li>
                <li><a href="${escapeHtml(data.urls.commentsFeed)}">评论 RSS</a></li>
                <li><a href="https://typecho.org">Typecho</a></li>
            </ul>
        </section>`);
  }

  return sections.join("\n        ");
}

function renderPost(post: HomePostView, data: HomeTemplateData): string {
  const categories = post.categories
    .map((category) => `<a href="${escapeHtml(data.urls.category(category.slug))}">${escapeHtml(category.name)}</a>`)
    .join(",");
  return `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            <h2 class="post-title" itemprop="name headline">
                <a itemprop="url" href="${escapeHtml(post.permalink)}">${escapeHtml(post.title)}</a>
            </h2>
            <ul class="post-meta">
                <li itemprop="author" itemscope itemtype="http://schema.org/Person">
                    作者: <a itemprop="name" href="${escapeHtml(data.urls.origin)}/author/${post.authorId}/" rel="author">${escapeHtml(post.authorName)}</a>
                </li>
                <li>时间: <time datetime="${escapeHtml(post.iso)}" itemprop="datePublished">${escapeHtml(post.date)}</time></li>
                <li>分类: ${categories}</li>
                <li itemprop="interactionCount">
                    <a itemprop="discussionUrl" href="${escapeHtml(post.permalink)}#comments">${escapeHtml(commentCountLabel(post.commentsNum))}</a>
                </li>
            </ul>
            <div class="post-content" itemprop="articleBody">
                ${post.bodyHtml}
            </div>
        </article>`;
}

export function renderHomePage(data: HomeTemplateData): string {
  const { urls, site, theme } = data;
  const year = new Date().getUTCFullYear();

  const brand = theme.logoUrl
    ? `<a id="logo" href="${escapeHtml(urls.site)}">
                        <img src="${escapeHtml(theme.logoUrl)}" alt="${escapeHtml(site.title)}"/>
                    </a>`
    : `<a id="logo" href="${escapeHtml(urls.site)}">${escapeHtml(site.title)}</a>
                    <p class="description">${escapeHtml(site.description)}</p>`;

  const pageLinks = data.pages
    .map((page) => `<a href="${escapeHtml(page.permalink)}" title="${escapeHtml(page.title)}">${escapeHtml(page.title)}</a>`)
    .join("\n                    ");

  const postList =
    data.posts.length > 0
      ? data.posts.map((post) => renderPost(post, data)).join("\n        ")
      : `<article class="post">
            <h2 class="post-title">没有找到内容</h2>
        </article>`;

  return `<!DOCTYPE HTML>
<html>
<head>
    <meta charset="${escapeHtml(site.charset)}">
    <meta name="renderer" content="webkit">
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
    <title>${escapeHtml(site.title)}</title>
    <meta name="generator" content="${escapeHtml(site.generator)}" />
    <link rel="stylesheet" href="/usr/themes/default/normalize.css">
    <link rel="stylesheet" href="/usr/themes/default/grid.css">
    <link rel="stylesheet" href="/usr/themes/default/style.css">
</head>
<body>

<header id="header" class="clearfix">
    <div class="container">
        <div class="row">
            <div class="site-name col-mb-12 col-9">
                ${brand}
            </div>
            <div class="site-search col-3 kit-hidden-tb">
                <form id="search" method="post" action="${escapeHtml(urls.site)}" role="search">
                    <label for="s" class="sr-only">搜索关键字</label>
                    <input type="text" id="s" name="s" class="text" placeholder="输入关键字搜索"/>
                    <button type="submit" class="submit">搜索</button>
                </form>
            </div>
            <div class="col-mb-12">
                <nav id="nav-menu" class="clearfix" role="navigation">
                    <a class="current" href="${escapeHtml(urls.site)}">首页</a>
                    ${pageLinks}
                </nav>
            </div>
        </div><!-- end .row -->
    </div>
</header><!-- end #header -->
<div id="body">
    <div class="container">
        <div class="row">

        <div class="col-mb-12 col-8" id="main" role="main">
            ${postList}
            ${renderPageNav(data)}
        </div><!-- end #main-->

        <div class="col-mb-12 col-offset-1 col-3 kit-hidden-tb" id="secondary" role="complementary">
        ${renderSidebar(data)}
        </div><!-- end #sidebar -->
        </div><!-- end .row -->
    </div>
</div><!-- end #body -->

<footer id="footer" role="contentinfo">
    &copy; ${year} <a href="${escapeHtml(urls.site)}">${escapeHtml(site.title)}</a>.
    由 <a href="https://typecho.org">Typecho</a> 强力驱动.
</footer><!-- end #footer -->

</body>
</html>`;
}

export { formatDate, isoDate };
