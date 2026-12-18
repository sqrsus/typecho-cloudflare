import { escapeHtml } from "@typecho-cloudflare/core";
import { adminNav, pageTitle } from "./admin-shell";

export interface DashboardData {
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  siteUrl: string;
  stats: {
    posts: number;
    drafts: number;
    pages: number;
    comments: number;
    pendingComments: number;
    categories: number;
    tags: number;
    attachments: number;
    users: number;
  };
  recentPosts: Array<{ cid: number; title: string; status: string; date: string }>;
  recentComments: Array<{ coid: number; author: string; text: string; postTitle: string; status: string }>;
  latestVersion: string;
}

export function renderAdminDashboard(data: DashboardData): string {
  const s = data.stats;
  const statCards = [
    ["文章", s.posts, "/admin/manage-posts.php"],
    ["草稿", s.drafts, "/admin/manage-posts.php?status=draft"],
    ["页面", s.pages, "/admin/manage-pages.php"],
    ["评论", s.comments, "/admin/manage-comments.php"],
    ["待审评论", s.pendingComments, "/admin/manage-comments.php?status=waiting"],
    ["分类", s.categories, "/admin/manage-categories.php"],
    ["标签", s.tags, "/admin/manage-tags.php"],
    ["文件", s.attachments, "/admin/manage-medias.php"],
  ]
    .map(([label, value, href]) => `<li><a href="${href}"><strong>${value}</strong><span>${label}</span></a></li>`)
    .join("");
  const posts = data.recentPosts
    .map(
      (post) =>
        `<li><a href="/admin/write-post.php?cid=${post.cid}">${escapeHtml(post.title)}</a> <span class="text-muted">[${escapeHtml(post.status)}] ${escapeHtml(post.date)}</span></li>`,
    )
    .join("");
  const comments = data.recentComments
    .map(
      (comment) =>
        `<li><cite>${escapeHtml(comment.author)}</cite> 评论于 <a href="/admin/manage-comments.php?cid=${comment.coid}">${escapeHtml(comment.postTitle)}</a> <span class="text-muted">[${escapeHtml(comment.status)}]</span></li>`,
    )
    .join("");
  const body = `
    <div class="row typecho-page-main">
        <div class="col-mb-12 col-tb-12">
            <div class="typecho-dashboard">
                <ul class="typecho-dashboard-stats">${statCards}</ul>
            </div>
            <div class="message notice"><ul><li>欢迎回来，${escapeHtml(data.screenName)}。你正在使用 Typecho ${escapeHtml(data.latestVersion)}（Cloudflare 免费版移植）。</li></ul></div>
            <div class="row">
                <div class="col-mb-12 col-tb-6">
                    <section class="widget"><h3 class="widget-title">最近文章</h3><ul class="widget-list">${posts || "<li>暂无文章</li>"}</ul></section>
                </div>
                <div class="col-mb-12 col-tb-6">
                    <section class="widget"><h3 class="widget-title">最近评论</h3><ul class="widget-list">${comments || "<li>暂无评论</li>"}</ul></section>
                </div>
            </div>
            <p><a href="${escapeHtml(data.siteUrl)}">查看站点</a> &bull; <a href="/admin/write-post.php">写文章</a> &bull; <a href="/admin/options-general.php">站点设置</a></p>
        </div>
    </div>`;
  return `<!DOCTYPE HTML>
<html><head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>控制面板 - ${escapeHtml(data.siteTitle)} - Powered by Typecho</title><meta name="robots" content="noindex, nofollow">
    <link rel="stylesheet" href="/admin/css/normalize.css"><link rel="stylesheet" href="/admin/css/grid.css"><link rel="stylesheet" href="/admin/css/style.css">
</head><body>
    ${adminNav(data.screenName)}
    <main class="main"><div class="body container">
        ${pageTitle("控制面板")}
        ${body}
    </div></main>
    <script src="/admin/js/jquery.js"></script><script src="/admin/js/typecho.js"></script>
</body></html>`;
}
