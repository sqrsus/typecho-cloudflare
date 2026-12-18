import { escapeHtml } from "@typecho-cloudflare/core";
import { adminNav, pageTitle } from "./admin-shell";

export interface ManageRow {
  id: number;
  label: string;
  editUrl: string;
  date: string;
  status: string;
  extra: string;
}

export interface ManagePageData {
  kind: "post" | "page" | "comment" | "media";
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  rows: ManageRow[];
  page: number;
  totalPages: number;
  keywords: string;
  statusFilter: string;
}

const LABELS: Record<string, { title: string; write?: string }> = {
  post: { title: "管理文章", write: "写文章" },
  page: { title: "管理页面", write: "写页面" },
  comment: { title: "管理评论" },
  media: { title: "管理文件", write: "上传文件" },
};

export function renderManagePage(data: ManagePageData): string {
  const l = LABELS[data.kind];
  const rows = data.rows.map((row) => `<tr>
    <td class="check-cell"><input type="checkbox" name="cid[]" value="${row.id}" /></td>
    <td><a href="${escapeHtml(row.editUrl)}">${escapeHtml(row.label)}</a></td>
    <td>${escapeHtml(row.date)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.extra)}</td>
</tr>`).join("");
  const pages = Array.from({ length: data.totalPages }, (_, index) => index + 1)
    .map((n) => `<li${n === data.page ? ' class="current"' : ""}><a href="?page=${n}">${n}</a></li>`).join("");
  const writeLink = l.write ? `<div class="typecho-page-title"><a href="/admin/write-${data.kind === "page" ? "page" : "post"}.php">${l.write}</a></div>` : "";
  return `<!DOCTYPE HTML>
<html><head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>${l.title} - ${escapeHtml(data.siteTitle)} - Powered by Typecho</title><meta name="robots" content="noindex, nofollow">
    <link rel="stylesheet" href="/admin/css/normalize.css"><link rel="stylesheet" href="/admin/css/grid.css"><link rel="stylesheet" href="/admin/css/style.css">
</head><body>
    ${adminNav(data.screenName)}
    <main class="main"><div class="body container">
        ${pageTitle(l.title)}${writeLink}
        <div class="row typecho-page-main"><div class="col-mb-12 typecho-list">
            <form method="get" class="typecho-list-operate">
                <input type="text" name="keywords" value="${escapeHtml(data.keywords)}" class="text" placeholder="搜索" />
                <button type="submit" class="btn btn-s">搜索</button>
            </form>
            <form method="post" name="manage_${data.kind}s" class="operate-form">
                <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                <table class="typecho-table"><thead><tr><th></th><th>标题</th><th>日期</th><th>状态</th><th></th></tr></thead><tbody>${rows}</tbody></table>
            </form>
            <ol class="page-navigator">${pages}</ol>
        </div></div>
    </div></main>
    <script src="/admin/js/jquery.js"></script><script src="/admin/js/typecho.js"></script>
</body></html>`;
}
