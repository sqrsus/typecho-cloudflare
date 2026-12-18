import { escapeHtml, stripHtml } from "@typecho-cloudflare/core";
import type { ThemeArchiveData, ThemeCommentView, ThemePagination, ThemePostView, ThemeSingleData } from "./theme";

/**
 * Port of the bundled classic-22 theme. Keeps the original DOM structure, class
 * names and stylesheet hooks so the theme's static CSS applies unchanged.
 */

function commentCountLabel(count: number): string {
  if (count <= 0) return "暂无评论";
  if (count === 1) return "1 条评论";
  return `${count} 条评论`;
}

function commentExcerpt(text: string, length: number): string {
  const plain = stripHtml(text).trim();
  return escapeHtml(plain.length > length ? `${plain.slice(0, length)}...` : plain);
}

function renderPagination(pagination: ThemePagination | null): string {
  if (!pagination || pagination.total <= 1) return "";
  const items: string[] = [];
  if (pagination.prev) items.push(`<li class="prev"><a href="${escapeHtml(pagination.prev)}">前一页</a></li>`);
  for (const item of pagination.items) {
    items.push(
      item.current
        ? `<li class="current"><a href="${escapeHtml(item.href)}">${item.page}</a></li>`
        : `<li><a href="${escapeHtml(item.href)}">${item.page}</a></li>`,
    );
  }
  if (pagination.next) items.push(`<li class="next"><a href="${escapeHtml(pagination.next)}">后一页</a></li>`);
  return `<ul class="page-navigator">${items.join("")}</ul>`;
}

function renderHeader(data: ThemeArchiveData | ThemeSingleData, title: string, colorSchema: string | null): string {
  const { urls, site, theme } = data;
  const brand = theme.logoUrl
    ? `<li><a href="${escapeHtml(urls.site)}" class="brand"><img src="${escapeHtml(theme.logoUrl)}" alt="${escapeHtml(site.title)}"></a></li>`
    : `<li><a href="${escapeHtml(urls.site)}" class="brand">${escapeHtml(site.title)}</a></li>
            <li class="desc">${escapeHtml(site.description)}</li>`;
  const pageLinks = data.pages
    .map((page) => `<li><a href="${escapeHtml(page.permalink)}">${escapeHtml(page.title)}</a></li>`)
    .join("\n            ");
  return `<!DOCTYPE html>
<html lang="zh-Hans"${colorSchema ? ` data-theme="${escapeHtml(colorSchema)}"` : ""}>
<head>
    <meta charset="${escapeHtml(site.charset)}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="/usr/themes/classic-22/static/css/style.css">
    ${colorSchema === "customize" ? '<link rel="stylesheet" href="/usr/themes/classic-22/theme.css">' : ""}
    <link rel="alternate" type="application/rss+xml" title="文章 RSS" href="${escapeHtml(urls.feed)}" />
</head>
<body>
<header class="site-navbar container-fluid">
    <nav>
        <ul class="site-name">
            ${brand}
        </ul>
    </nav>
    <nav class="site-nav">
        <input type="checkbox" id="nav-toggler">
        <ul class="nav-menu">
            <li><a href="${escapeHtml(urls.site)}"${data.archiveIsIndex ? ' class="active"' : ""}>首页</a></li>
            ${pageLinks}
            <li>
                <form method="post" action="${escapeHtml(urls.site)}">
                    <input type="search" id="s" name="s">
                </form>
            </li>
        </ul>
    </nav>
</header>
`;
}

function renderFooter(data: ThemeArchiveData | ThemeSingleData): string {
  const year = new Date().getUTCFullYear();
  return `<footer class="site-footer container-fluid">
    <div class="d-flex justify-content-between">
        <ul class="list-inline text-muted">
            <li>&copy; ${year} <a href="${escapeHtml(data.urls.site)}">${escapeHtml(data.site.title)}</a></li>
            <li><a href="${escapeHtml(data.urls.feed)}">RSS</a></li>
        </ul>
        <ul class="list-inline text-muted">
            <li>Powered by <a href="https://typecho.org">Typecho</a></li>
        </ul>
    </div>
</footer>
</body>
</html>`;
}

function renderPostMeta(post: ThemePostView, data: ThemeArchiveData | ThemeSingleData, metaType: "archive" | "post" | "page"): string {
  const categories = post.categories
    .map((category) => `<a href="${escapeHtml(data.urls.category(category.slug))}">${escapeHtml(category.name)}</a>`)
    .join(", ");
  const meta =
    metaType === "page"
      ? ""
      : `<ul class="entry-meta list-inline text-muted">
            <li class="feather-calendar"><time datetime="${escapeHtml(post.iso)}" itemprop="datePublished">${escapeHtml(post.date)}</time></li>
            <li class="feather-folder">${categories}</li>
            <li class="feather-message"><a href="${escapeHtml(post.permalink)}#comments" itemprop="discussionUrl">${escapeHtml(commentCountLabel(post.commentsNum))}</a></li>
        </ul>`;
  return `<header class="entry-header text-center">
        <h1 class="entry-title" itemprop="name headline"><a href="${escapeHtml(post.permalink)}" itemprop="url">${escapeHtml(post.title)}</a></h1>
        ${meta}
    </header>`;
}

export function renderClassicArchive(data: ThemeArchiveData, colorSchema: string | null): string {
  const isIndex = data.archive.type === "index" || data.archive.type === "front";
  const heading = isIndex
    ? ""
    : `<h6 class="text-center text-muted">${escapeHtml(data.archive.title)}</h6>`;
  const posts =
    data.posts.length > 0
      ? data.posts
          .map(
            (post) => `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, "archive")}
            <div class="entry-content fmt" itemprop="articleBody">
                ${post.excerptHtml || post.bodyHtml}
                ${post.hasMore ? `<p class="more"><a href="${escapeHtml(post.permalink)}" title="${escapeHtml(post.title)}">阅读全文</a></p>` : ""}
            </div>
        </article>
        <hr class="post-separator">`,
          )
          .join("\n        ")
      : `<article class="post"><div class="entry-content fmt text-center" itemprop="articleBody"><p>没有找到内容</p></div></article>`;

  return `${renderHeader(data, data.site.title, colorSchema)}
<main class="container">
    <div class="container-thin">
        ${heading}
        ${posts}
        <nav>${renderPagination(data.pagination)}</nav>
    </div>
</main>
${renderFooter(data)}`;
}

function renderComment(comment: ThemeCommentView, data: ThemeSingleData): string {
  const children =
    comment.children.length > 0
      ? `<ol class="comment-children">${comment.children.map((child) => renderComment(child, data)).join("")}</ol>`
      : "";
  const awaiting =
    comment.status !== "approved" ? `<em class="comment-awaiting-moderation">你的评论正等待审核</em>` : "";
  return `<li id="${escapeHtml(comment.theId)}" class="comment-body comment-level-${comment.levels}">
        <div class="comment-author"><cite class="fn">${escapeHtml(comment.author)}</cite></div>
        <div class="comment-meta"><a href="${escapeHtml(comment.permalink)}"><time datetime="${escapeHtml(comment.iso)}">${escapeHtml(comment.date)}</time></a> ${awaiting}</div>
        <div class="comment-content">${comment.textHtml}</div>
        ${children}
    </li>`;
}

function renderCommentForm(data: ThemeSingleData): string {
  const form = data.commentForm;
  if (!form.allowComment) return `<div class="text-center text-muted">评论已关闭</div>`;
  const identity = form.user
    ? `<p>登录身份：<a href="${escapeHtml(form.user.profileUrl)}">${escapeHtml(form.user.screenName)}</a><span class="mx-2 text-muted">&middot;</span><a href="${escapeHtml(form.user.logoutUrl)}">退出</a></p>`
    : `<div class="grid">
            <input type="text" placeholder="名字" name="author" id="author" value="${escapeHtml(form.remember.author)}" required/>
            <input type="email" placeholder="Email" name="mail" id="mail" value="${escapeHtml(form.remember.mail)}"${form.requireMail ? " required" : ""} />
            <input type="url" placeholder="http://网站${form.requireUrl ? "" : "（选填）"}" name="url" id="url" value="${escapeHtml(form.remember.url)}"${form.requireUrl ? " required" : ""} />
        </div>`;
  return `<div id="${escapeHtml(form.respondId)}" class="respond">
        <h5 id="response">你的评论</h5>
        <form method="post" action="${escapeHtml(form.action)}" id="comment-form" role="form">
            <input type="hidden" name="_" value="${escapeHtml(form.token)}" />
            <input type="hidden" name="parent" id="comment-parent" value="${form.replyTo > 0 ? form.replyTo : ""}" />
            <div class="grid"><textarea placeholder="评论内容..." rows="4" cols="300" name="text" id="textarea" required>${escapeHtml(form.remember.text)}</textarea></div>
            ${identity}
            <button type="submit">提交评论</button>
        </form>
    </div>`;
}

export function renderClassicSingle(data: ThemeSingleData, colorSchema: string | null): string {
  const post = data.post;
  const isPage = data.kind === "page";
  const content = post.isHidden
    ? `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, isPage ? "page" : "post")}
            <div class="entry-content fmt" itemprop="articleBody">${post.bodyHtml}</div>
        </article>`
    : `<article class="post" itemscope itemtype="http://schema.org/BlogPosting">
            ${renderPostMeta(post, data, isPage ? "page" : "post")}
            <div class="entry-content fmt" itemprop="articleBody">
                ${post.bodyHtml}
                ${data.kind === "post" ? `<p itemprop="keywords">标签：${data.tagsHtml || "无"}</p>` : ""}
            </div>
        </article>`;

  const near =
    data.kind === "post"
      ? `<nav class="post-nav"><ul class="page-navigator">
            <li class="prev">${data.prev ? `<a href="${escapeHtml(data.prev.permalink)}">${escapeHtml(data.prev.title)}</a>` : "没有了"}</li>
            <li class="next">${data.next ? `<a href="${escapeHtml(data.next.permalink)}">${escapeHtml(data.next.title)}</a>` : "没有了"}</li>
        </ul></nav>`
      : `<hr class="post-separator">`;

  const comments = `<div id="comments">
        ${data.comments.length > 0
          ? `<h2 class="text-center">${escapeHtml(commentCountLabel(data.commentTotal))}</h2>
            <ol class="comment-list">${data.comments.map((comment) => renderComment(comment, data)).join("")}</ol>
            <nav>${renderPagination(data.commentPagination)}</nav>`
          : ""}
        ${renderCommentForm(data)}
    </div>`;

  return `${renderHeader(data, `${post.title} | ${data.site.title}`, colorSchema)}
<main class="container">
    <div class="container-thin">
        ${content}
        ${near}
        ${data.isNotFound ? "" : comments}
    </div>
</main>
${renderFooter(data)}`;
}

export function renderClassicNotFound(data: ThemeArchiveData | ThemeSingleData, colorSchema: string | null): string {
  return `${renderHeader(data, `404 | ${data.site.title}`, colorSchema)}
<main class="container">
    <div class="container-thin">
        <h1 class="text-center" style="font-size: 4rem; margin-bottom: 2rem">404</h1>
        <ul style="margin-bottom: 2rem">
            <li>当前页面无法访问，可能没权限或已删除。</li>
        </ul>
        <p class="text-center"><a href="${escapeHtml(data.urls.site)}" role="button" class="outline">回首页</a></p>
    </div>
</main>
${renderFooter(data)}`;
}
