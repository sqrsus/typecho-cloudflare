import { escapeHtml, stripHtml } from "@typecho-cloudflare/core";
import type { MonthlyArchiveRecord } from "../db/contents";
import type { UrlSet } from "../lib/view";

export interface ThemeUrls extends UrlSet {
  author(uid: number, page?: number): string;
  tag(slug: string, page?: number): string;
  search(keywords: string, page?: number): string;
  date(year: number, month?: number, day?: number, page?: number): string;
  attachment(cid: number): string;
  comment(cid: number, type: "comment" | "trackback"): string;
  commentPage(permalink: string, page: number): string;
}

export interface ThemeSite {
  title: string;
  description: string;
  charset: string;
  generator: string;
  timezone: number;
}

export interface ThemePostView {
  cid: number;
  title: string;
  permalink: string;
  iso: string;
  date: string;
  authorId: number;
  authorName: string;
  categories: Array<{ mid?: number; name: string; slug: string }>;
  tags: Array<{ mid?: number; name: string; slug: string }>;
  commentsNum: number;
  bodyHtml: string;
  excerptHtml: string;
  hasMore: boolean;
  isHidden: boolean;
  /** Optional post like counter supplied by themes that track likes in fields. */
  likes?: number;
}

export interface ThemeCommentView {
  coid: number;
  author: string;
  authorUrl: string;
  textHtml: string;
  permalink: string;
  iso: string;
  date: string;
  status: string;
  theId: string;
  parent: number;
  levels: number;
  children: ThemeCommentView[];
}

export interface ThemePagination {
  current: number;
  total: number;
  prev?: string;
  next?: string;
  items: Array<{ page: number; href: string; current: boolean }>;
}

export interface ThemeBaseData {
  urls: ThemeUrls;
  site: ThemeSite;
  theme: { logoUrl: string; sidebarBlock: string[]; colorSchema: string | null; robes?: Record<string, unknown> };
  pages: Array<{ title: string; slug: string; permalink: string }>;
  /** Optional archive/post context used by third-party themes for active nav state. */
  archive?: { type: string; title: string };
  post?: { permalink: string };
  tags: Array<{ name: string; slug: string; count: number }>;
  recentPosts: Array<{ cid: number; title: string; permalink: string }>;
  /** Random recommendations supplied for themed 404 pages. */
  randomPosts?: Array<{ cid: number; title: string; permalink: string; cover?: string }>;
  recentComments: Array<{
    coid: number;
    cid: number;
    author: string;
    excerpt: string;
    permalink: string;
  }>;
  categories: Array<{ mid: number; name: string; slug: string; count: number }>;
  archives: MonthlyArchiveRecord[];
  user: { screenName: string } | null;
  archiveIsIndex: boolean;
}

export interface ThemeArchiveData extends ThemeBaseData {
  archive: {
    title: string;
    description: string;
    type: string;
    url: string;
    feedUrl: string;
  };
  posts: ThemePostView[];
  pagination: ThemePagination;
}

export interface ThemeCommentForm {
  action: string;
  token: string;
  respondId: string;
  allowComment: boolean;
  requireMail: boolean;
  requireUrl: boolean;
  remember: { author: string; mail: string; url: string; text: string };
  user: { screenName: string; profileUrl: string; logoutUrl: string } | null;
  replyTo: number;
}

export interface ThemeSingleData extends ThemeBaseData {
  isNotFound: boolean;
  post: ThemePostView;
  kind: "post" | "page" | "attachment";
  tagsHtml: string;
  comments: ThemeCommentView[];
  commentTotal: number;
  commentPagination: ThemePagination | null;
  commentForm: ThemeCommentForm;
  prev?: { title: string; permalink: string };
  next?: { title: string; permalink: string };
  attachmentUrl?: string;
  attachmentIsImage?: boolean;
  /** CIDs the current visitor has liked (read from `like_<cid>` cookies). */
  likedCids?: Set<number>;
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

export function commentCountLabel(count: number): string {
  if (count <= 0) return "暂无评论";
  if (count === 1) return "仅有一条评论";
  return `已有 ${count} 条评论`;
}

function commentExcerpt(text: string, length: number): string {
  const plain = stripHtml(text).trim();
  const truncated = plain.length > length ? `${plain.slice(0, length)}...` : plain;
  return escapeHtml(truncated);
}

function renderPagination(pagination: ThemePagination | null): string {
  if (!pagination || pagination.total <= 1) return "";
  const items: string[] = [];
  if (pagination.prev) {
    items.push(`<li class="prev"><a href="${escapeHtml(pagination.prev)}">&laquo; 前一页</a></li>`);
  }
  for (const item of pagination.items) {
    items.push(
      item.current
        ? `<li class="current"><a href="${escapeHtml(item.href)}">${item.page}</a></li>`
        : `<li><a href="${escapeHtml(item.href)}">${item.page}</a></li>`,
    );
  }
  if (pagination.next) {
    items.push(`<li class="next"><a href="${escapeHtml(pagination.next)}">后一页 &raquo;</a></li>`);
  }
  return `<ol class="page-navigator">${items.join("")}</ol>`;
}

function renderSidebar(data: ThemeBaseData): string {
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
          `<li><a href="${escapeHtml(comment.permalink)}">${escapeHtml(comment.author)}</a>: ${commentExcerpt(comment.excerpt, 35)}</li>`,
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

function renderHeader(data: ThemeBaseData, title: string, bodyClass = ""): string {
  const { urls, site, theme } = data;
  const brand = theme.logoUrl
    ? `<a id="logo" href="${escapeHtml(urls.site)}">
                        <img src="${escapeHtml(theme.logoUrl)}" alt="${escapeHtml(site.title)}"/>
                    </a>`
    : `<a id="logo" href="${escapeHtml(urls.site)}">${escapeHtml(site.title)}</a>
                    <p class="description">${escapeHtml(site.description)}</p>`;

  const pageLinks = data.pages
    .map(
      (page) =>
        `<a href="${escapeHtml(page.permalink)}" title="${escapeHtml(page.title)}">${escapeHtml(page.title)}</a>`,
    )
    .join("\n                    ");

  return `<!DOCTYPE HTML>
<html>
<head>
    <meta charset="${escapeHtml(site.charset)}">
    <meta name="renderer" content="webkit">
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="generator" content="${escapeHtml(site.generator)}" />
    <link rel="stylesheet" href="/usr/themes/default/normalize.css">
    <link rel="stylesheet" href="/usr/themes/default/grid.css">
    <link rel="stylesheet" href="/usr/themes/default/style.css">
    <link rel="alternate" type="application/rss+xml" title="文章 RSS" href="${escapeHtml(urls.feed)}" />
    <link rel="alternate" type="application/rss+xml" title="评论 RSS" href="${escapeHtml(urls.commentsFeed)}" />
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>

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
                    <a${data.archiveIsIndex ? ' class="current"' : ""} href="${escapeHtml(urls.site)}">首页</a>
                    ${pageLinks}
                </nav>
            </div>
        </div><!-- end .row -->
    </div>
</header><!-- end #header -->
<div id="body">
    <div class="container">
        <div class="row">
`;
}

function renderFooter(data: ThemeBaseData): string {
  const year = new Date().getUTCFullYear();
  return `
        </div><!-- end .row -->
    </div>
</div><!-- end #body -->

<footer id="footer" role="contentinfo">
    &copy; ${year} <a href="${escapeHtml(data.urls.site)}">${escapeHtml(data.site.title)}</a>.
    由 <a href="https://typecho.org">Typecho</a> 强力驱动.
</footer><!-- end #footer -->

</body>
</html>`;
}

function renderPostMeta(post: ThemePostView, data: ThemeBaseData, metaType: "archive" | "post" | "page"): string {
  const titleTag = metaType === "archive" ? "h2" : "h1";
  const categories = post.categories
    .map((category) => `<a href="${escapeHtml(data.urls.category(category.slug))}">${escapeHtml(category.name)}</a>`)
    .join(",");
  if (metaType === "page") {
    return `<${titleTag} class="post-title" itemprop="name headline">
        <a itemprop="url" href="${escapeHtml(post.permalink)}">${escapeHtml(post.title)}</a>
    </${titleTag}>`;
  }
  const commentItem =
    metaType === "archive"
      ? `<li itemprop="interactionCount">
                    <a itemprop="discussionUrl" href="${escapeHtml(post.permalink)}#comments">${escapeHtml(commentCountLabel(post.commentsNum))}</a>
                </li>`
      : "";
  return `<${titleTag} class="post-title" itemprop="name headline">
        <a itemprop="url" href="${escapeHtml(post.permalink)}">${escapeHtml(post.title)}</a>
    </${titleTag}>
    <ul class="post-meta">
        <li itemprop="author" itemscope itemtype="http://schema.org/Person">
            作者: <a itemprop="name" href="${escapeHtml(data.urls.author(post.authorId))}" rel="author">${escapeHtml(post.authorName)}</a>
        </li>
        <li>时间: <time datetime="${escapeHtml(post.iso)}" itemprop="datePublished">${escapeHtml(post.date)}</time></li>
        <li>分类: ${categories}</li>
        ${commentItem}
    </ul>`;
}

export function renderArchivePage(data: ThemeArchiveData): string {
  const title =
    data.archive.type === "index" || data.archive.type === "front"
      ? data.site.title
      : data.archive.title;
  const heading =
    data.archive.type === "index" || data.archive.type === "front"
      ? ""
      : `<h3 class="archive-title">${escapeHtml(data.archive.title)}</h3>`;

  const posts =
    data.posts.length > 0
      ? data.posts
          .map(
            (post) => `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, "archive")}
            <div class="post-content" itemprop="articleBody">
                ${post.excerptHtml || post.bodyHtml}
                ${post.hasMore ? `<p class="more"><a href="${escapeHtml(post.permalink)}" title="${escapeHtml(post.title)}">阅读剩余部分</a></p>` : ""}
            </div>
        </article>`,
          )
          .join("\n        ")
      : `<article class="post">
            <h2 class="post-title">没有找到内容</h2>
        </article>`;

  return `${renderHeader(data, title)}
        <div class="col-mb-12 col-8" id="main" role="main">
            ${heading}
            ${posts}
            ${renderPagination(data.pagination)}
        </div><!-- end #main-->

        <div class="col-mb-12 col-offset-1 col-3 kit-hidden-tb" id="secondary" role="complementary">
        ${renderSidebar(data)}
        </div><!-- end #sidebar -->
${renderFooter(data)}`;
}

function renderComment(comment: ThemeCommentView, data: ThemeSingleData): string {
  const classes = ["comment-body"];
  if (comment.levels > 0) {
    classes.push("comment-child");
    classes.push(comment.levels % 2 === 1 ? "comment-level-odd" : "comment-level-even");
  } else {
    classes.push("comment-parent");
  }
  classes.push(comment.coid % 2 === 0 ? "comment-even" : "comment-odd");
  const children =
    comment.children.length > 0
      ? `<div class="comment-children" itemprop="discusses">
                <ol class="comment-list">${comment.children.map((child) => renderComment(child, data)).join("")}</ol>
            </div>`
      : "";
  const reply =
    data.commentForm.allowComment && comment.levels >= 0
      ? `<div class="comment-reply"><a href="${escapeHtml(data.post.permalink)}?replyTo=${comment.coid}#${escapeHtml(data.commentForm.respondId)}" rel="nofollow" class="comment-reply-link" data-coid="${comment.coid}" data-respond="${escapeHtml(data.commentForm.respondId)}">回复</a></div>`
      : "";
  const awaiting =
    comment.status !== "approved"
      ? `<em class="comment-awaiting-moderation">您的评论正等待审核!</em>`
      : "";
  return `<li itemscope itemtype="http://schema.org/UserComments" id="${escapeHtml(comment.theId)}" class="${classes.join(" ")}">
            <div class="comment-author" itemprop="creator" itemscope itemtype="http://schema.org/Person">
                <span itemprop="image"><img src="https://secure.gravatar.com/avatar/?d=mp&amp;s=32" alt="" class="avatar" height="32" width="32" /></span>
                <cite class="fn" itemprop="name">${escapeHtml(comment.author)}</cite>
            </div>
            <div class="comment-meta">
                <a href="${escapeHtml(comment.permalink)}"><time itemprop="commentTime" datetime="${escapeHtml(comment.iso)}">${escapeHtml(comment.date)}</time></a>
                ${awaiting}
            </div>
            <div class="comment-content" itemprop="commentText">${comment.textHtml}</div>
            ${reply}
            ${children}
        </li>`;
}

function renderCommentForm(data: ThemeSingleData): string {
  const form = data.commentForm;
  if (!form.allowComment) {
    return `<h3>评论已关闭</h3>`;
  }
  const identity = form.user
    ? `<p>登录身份: <a href="${escapeHtml(form.user.profileUrl)}">${escapeHtml(form.user.screenName)}</a>. <a href="${escapeHtml(form.user.logoutUrl)}" title="Logout">退出 &raquo;</a></p>`
    : `<p>
                        <label for="author" class="required">称呼</label>
                        <input type="text" name="author" id="author" class="text" value="${escapeHtml(form.remember.author)}" required/>
                    </p>
                    <p>
                        <label for="mail"${form.requireMail ? ' class="required"' : ""}>Email</label>
                        <input type="email" name="mail" id="mail" class="text" value="${escapeHtml(form.remember.mail)}"${form.requireMail ? " required" : ""} />
                    </p>
                    <p>
                        <label for="url"${form.requireUrl ? ' class="required"' : ""}>网站</label>
                        <input type="url" name="url" id="url" class="text" placeholder="http://" value="${escapeHtml(form.remember.url)}"${form.requireUrl ? " required" : ""} />
                    </p>`;
  return `<div id="${escapeHtml(form.respondId)}" class="respond">
            <div class="cancel-comment-reply">
                <a id="cancel-comment-reply-link" href="${escapeHtml(data.post.permalink)}#${escapeHtml(form.respondId)}" style="display:none;">取消回复</a>
            </div>
            <h3 id="response">添加新评论</h3>
            <form method="post" action="${escapeHtml(form.action)}" id="comment-form" role="form">
                <input type="hidden" name="_" value="${escapeHtml(form.token)}" />
                <input type="hidden" name="parent" id="comment-parent" value="${form.replyTo > 0 ? form.replyTo : ""}" />
                ${identity}
                <p>
                    <label for="textarea" class="required">内容</label>
                    <textarea rows="8" cols="50" name="text" id="textarea" class="textarea" required>${escapeHtml(form.remember.text)}</textarea>
                </p>
                <p><button type="submit" class="submit">提交评论</button></p>
            </form>
        </div>`;
}

export function renderSinglePage(data: ThemeSingleData): string {
  const post = data.post;
  const title = data.isNotFound ? "页面没找到" : post.title;
  const content = data.isNotFound
    ? `<div class="error-page">
        <h2 class="post-title">404 - 页面没找到</h2>
        <p>你想查看的页面已被转移或删除了, 要不要搜索看看: </p>
        <form method="post" action="${escapeHtml(data.urls.site)}">
            <p><input type="text" name="s" class="text" autofocus/></p>
            <p><button type="submit" class="submit">搜索</button></p>
        </form>
    </div>`
    : post.isHidden
      ? `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, data.kind === "page" ? "page" : "post")}
            <div class="post-content protected" itemprop="articleBody">
                ${post.bodyHtml}
            </div>
        </article>`
      : `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, data.kind === "page" ? "page" : "post")}
            <div class="post-content" itemprop="articleBody">
                ${post.bodyHtml}
            </div>
            ${data.kind === "post" ? `<p itemprop="keywords" class="tags">标签: ${data.tagsHtml}</p>` : ""}
        </article>`;

  const commentsSection = data.isNotFound
    ? ""
    : `<div id="comments">
        ${data.comments.length > 0
          ? `<h3>${escapeHtml(commentCountLabel(data.commentTotal))}</h3>
            <ol class="comment-list">${data.comments.map((comment) => renderComment(comment, data)).join("")}</ol>
            ${renderPagination(data.commentPagination)}`
          : ""}
        ${renderCommentForm(data)}
    </div>`;

  const near =
    data.kind === "post" && !data.isNotFound
      ? `<ul class="post-near">
        <li>上一篇: ${data.prev ? `<a href="${escapeHtml(data.prev.permalink)}" title="${escapeHtml(data.prev.title)}">${escapeHtml(data.prev.title)}</a>` : "没有了"}</li>
        <li>下一篇: ${data.next ? `<a href="${escapeHtml(data.next.permalink)}" title="${escapeHtml(data.next.title)}">${escapeHtml(data.next.title)}</a>` : "没有了"}</li>
    </ul>`
      : "";

  return `${renderHeader(data, title)}
        <div class="col-mb-12 col-8" id="main" role="main">
            ${content}
            ${commentsSection}
            ${near}
        </div><!-- end #main-->

        <div class="col-mb-12 col-offset-1 col-3 kit-hidden-tb" id="secondary" role="complementary">
        ${renderSidebar(data)}
        </div><!-- end #sidebar -->
${renderFooter(data)}`;
}

export function renderNotFoundPage(data: ThemeBaseData): string {
  return `${renderHeader(data, "页面没找到")}
        <div class="col-mb-12 col-tb-8 col-tb-offset-2">
            <div class="error-page">
                <h2 class="post-title">404 - 页面没找到</h2>
                <p>你想查看的页面已被转移或删除了, 要不要搜索看看: </p>
                <form method="post" action="${escapeHtml(data.urls.site)}">
                    <p><input type="text" name="s" class="text" autofocus/></p>
                    <p><button type="submit" class="submit">搜索</button></p>
                </form>
            </div>
        </div><!-- end #content-->
${renderFooter(data)}`;
}

export { formatDate, isoDate } from "../lib/view";
