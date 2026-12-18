import { escapeHtml } from "@typecho-cloudflare/core";
import { adminDocument } from "./admin-pages";

export interface ManageRow {
  id: number;
  label: string;
  editUrl: string;
  date: string;
  status: string;
  extra: string;
}

export interface BulkButton {
  label: string;
  do: string;
  status?: string;
  confirm?: string;
}

export interface StatusTab {
  label: string;
  href: string;
  current: boolean;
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
  statusTabs?: StatusTab[];
  bulkAction?: string;
  bulkButtons?: BulkButton[];
  itemName?: "cid[]" | "coid[]";
  baseQuery?: string;
}

const LABELS: Record<string, { title: string; write?: string }> = {
  post: { title: "管理文章", write: "写文章" },
  page: { title: "管理页面", write: "写页面" },
  comment: { title: "管理评论" },
  media: { title: "管理文件", write: "上传文件" },
};

const STATUS_LABELS: Record<string, string> = {
  publish: "已发布",
  draft: "草稿",
  waiting: "待审核",
  private: "私密",
  hidden: "隐藏",
  approved: "已通过",
  spam: "垃圾",
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function renderManagePage(data: ManagePageData): string {
  const l = LABELS[data.kind];
  const itemName = data.itemName ?? "cid[]";
  const baseQuery = data.baseQuery ? `${data.baseQuery}&` : "";
  const rows = data.rows.map((row) => {
    const actions: string[] = [];
    if (data.kind === "comment") {
      actions.push(
        `<a href="/admin/manage-comments.php?coid=${row.id}">编辑</a>`,
        `<button type="submit" name="do" value="approved" class="btn btn-xs">通过</button>`,
        `<button type="submit" name="do" value="spam" class="btn btn-xs">垃圾</button>`,
        `<button type="submit" name="do" value="delete" class="btn btn-xs" formnovalidate data-confirm="确定删除这条评论吗？">删除</button>`,
      );
    } else {
      actions.push(`<a href="${escapeHtml(row.editUrl)}">编辑</a>`);
      actions.push(
        `<button type="submit" name="do" value="delete" class="btn btn-xs" formnovalidate data-confirm="确定删除所选项吗？">删除</button>`,
      );
    }
    const quickForm =
      data.kind === "comment" || data.kind === "post" || data.kind === "page"
        ? `<form method="post" action="${escapeHtml(data.bulkAction ?? "")}?_=${encodeURIComponent(data.csrfToken)}" class="row-quick-form">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            <input type="hidden" name="${data.kind === "comment" ? "coid[]" : "cid[]"}" value="${row.id}" />
            ${actions.join(" ")}
          </form>`
        : `<a href="${escapeHtml(row.editUrl)}">编辑</a>`;
    return `<tr>
    <td class="check-cell"><input type="checkbox" name="${itemName}" value="${row.id}" /></td>
    <td><a href="${escapeHtml(row.editUrl)}">${escapeHtml(row.label)}</a><div class="row-actions">${quickForm}</div></td>
    <td>${escapeHtml(row.date)}</td><td>${escapeHtml(statusLabel(row.status))}</td><td>${escapeHtml(row.extra)}</td>
</tr>`;
  }).join("");

  const tabs = (data.statusTabs ?? [])
    .map((tab) => `<li${tab.current ? ' class="current"' : ""}><a href="${escapeHtml(tab.href)}">${escapeHtml(tab.label)}</a></li>`)
    .join("");
  const bulkButtons = (data.bulkButtons ?? [])
    .map(
      (button) =>
        `<button type="button" class="btn btn-s" data-bulk data-do="${escapeHtml(button.do)}"${button.status ? ` data-status="${escapeHtml(button.status)}"` : ""}${button.confirm ? ` data-confirm="${escapeHtml(button.confirm)}"` : ""}>${escapeHtml(button.label)}</button>`,
    )
    .join(" ");
  const pages = Array.from({ length: data.totalPages }, (_, index) => index + 1)
    .map((n) => `<li${n === data.page ? ' class="current"' : ""}><a href="?${baseQuery}page=${n}">${n}</a></li>`).join("");
  const writeLink = l.write ? `<div class="typecho-page-title"><a href="/admin/write-${data.kind === "page" ? "page" : "post"}.php">${l.write}</a></div>` : "";
  const listForm = data.bulkAction
    ? `<form method="post" action="${escapeHtml(data.bulkAction)}?_=${encodeURIComponent(data.csrfToken)}" name="manage_${data.kind}s" class="operate-form">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            <input type="hidden" name="do" value="" />
            <input type="hidden" name="status" value="" />
            <div class="typecho-list-operate"><div class="operate">${bulkButtons}</div></div>
            <table class="typecho-table"><thead><tr><th><input type="checkbox" id="check-all" /></th><th>标题</th><th>日期</th><th>状态</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        </form>`
    : `<table class="typecho-table"><thead><tr><th></th><th>标题</th><th>日期</th><th>状态</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;

  const body = `<ul class="typecho-option-tabs">${tabs}</ul>
    <div class="row typecho-page-main"><div class="col-mb-12 typecho-list">
        <form method="get" class="typecho-list-operate">
            <input type="text" name="keywords" value="${escapeHtml(data.keywords)}" class="text" placeholder="搜索" />
            ${data.statusFilter ? `<input type="hidden" name="status" value="${escapeHtml(data.statusFilter)}" />` : ""}
            <button type="submit" class="btn btn-s">搜索</button>
        </form>
        ${listForm}
        <ol class="page-navigator">${pages}</ol>
    </div></div>
    <script>
    (function () {
      var listForm = document.querySelector(".operate-form");
      if (!listForm) return;
      var checkAll = document.getElementById("check-all");
      if (checkAll) {
        checkAll.addEventListener("change", function () {
          var boxes = listForm.querySelectorAll('tbody input[type="checkbox"]');
          for (var i = 0; i < boxes.length; i++) boxes[i].checked = checkAll.checked;
        });
      }
      var doInput = listForm.querySelector('input[name="do"]');
      var statusInput = listForm.querySelector('input[name="status"]');
      var bulkButtons = listForm.querySelectorAll("button[data-bulk]");
      for (var b = 0; b < bulkButtons.length; b++) {
        bulkButtons[b].addEventListener("click", function () {
          if (this.getAttribute("data-confirm") && !window.confirm(this.getAttribute("data-confirm"))) return;
          if (doInput) doInput.value = this.getAttribute("data-do") || "";
          if (statusInput) statusInput.value = this.getAttribute("data-status") || "";
          listForm.submit();
        });
      }
      var confirmForms = document.querySelectorAll("form.row-quick-form");
      for (var f = 0; f < confirmForms.length; f++) {
        confirmForms[f].addEventListener("submit", function (event) {
          var button = event.submitter;
          if (button && button.getAttribute("data-confirm") && !window.confirm(button.getAttribute("data-confirm"))) {
            event.preventDefault();
          }
        });
      }
    })();
    </script>`;
  return adminDocument({ body, csrfToken: data.csrfToken, screenName: data.screenName, siteTitle: data.siteTitle }, l.title);
}

export interface CommentEditData {
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  comment: {
    coid: number;
    cid: number;
    author: string;
    mail: string;
    url: string;
    ip: string;
    agent: string;
    text: string;
    status: string;
    date: string;
    parent: number;
  };
  postTitle: string;
  postPermalink: string;
}

export function renderCommentEdit(data: CommentEditData): string {
  const token = encodeURIComponent(data.csrfToken);
  const action = `/action/comments-edit?_=${token}`;
  const body = `<div class="row typecho-page-main" role="form"><div class="col-mb-12 col-tb-8 col-tb-offset-2">
      <div class="typecho-post-option">
        <p>评论于 <a href="${escapeHtml(data.postPermalink)}">${escapeHtml(data.postTitle)}</a>，当前状态：${escapeHtml(statusLabel(data.comment.status))}</p>
        <p class="description">IP: ${escapeHtml(data.comment.ip)} &nbsp; UA: ${escapeHtml(data.comment.agent)} &nbsp; 时间: ${escapeHtml(data.comment.date)}</p>
      </div>
      <form action="${escapeHtml(action)}" method="post">
        <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
        <input type="hidden" name="coid" value="${data.comment.coid}" />
        <ul class="typecho-option">
          <li><label class="typecho-label" for="author">作者</label><input type="text" id="author" name="author" class="w-100 text" value="${escapeHtml(data.comment.author)}" /></li>
          <li><label class="typecho-label" for="mail">邮箱</label><input type="text" id="mail" name="mail" class="w-100 text" value="${escapeHtml(data.comment.mail)}" /></li>
          <li><label class="typecho-label" for="url">网站</label><input type="text" id="url" name="url" class="w-100 text" value="${escapeHtml(data.comment.url)}" /></li>
          <li><label class="typecho-label" for="text">内容</label><textarea id="text" name="text" class="w-100" rows="8">${escapeHtml(data.comment.text)}</textarea></li>
          <li>
            <button type="submit" name="do" value="edit" class="btn primary">保存修改</button>
            <button type="submit" name="do" value="approved" class="btn">设为已通过</button>
            <button type="submit" name="do" value="waiting" class="btn">设为待审核</button>
            <button type="submit" name="do" value="spam" class="btn">标记垃圾</button>
            <button type="submit" name="do" value="delete" class="btn" formnovalidate data-confirm="确定删除这条评论吗？">删除</button>
          </li>
        </ul>
      </form>
      <section class="typecho-post-option">
        <h3>回复该评论</h3>
        <form action="${escapeHtml(action)}" method="post">
          <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
          <input type="hidden" name="coid" value="${data.comment.coid}" />
          <ul class="typecho-option">
            <li><label class="typecho-label" for="reply-text">回复内容</label><textarea id="reply-text" name="text" class="w-100" rows="4" required></textarea></li>
            <li><button type="submit" name="do" value="reply" class="btn primary">发表回复</button>
                <a href="/admin/manage-comments.php" class="btn">返回列表</a></li>
          </ul>
        </form>
      </section>
    </div></div>
    <script>
    (function () {
      var forms = document.querySelectorAll("form");
      for (var i = 0; i < forms.length; i++) {
        forms[i].addEventListener("submit", function (event) {
          var button = event.submitter;
          if (button && button.getAttribute("data-confirm") && !window.confirm(button.getAttribute("data-confirm"))) {
            event.preventDefault();
          }
        });
      }
    })();
    </script>`;
  const title = `编辑评论 #${data.comment.coid}`;
  return adminDocument({ body, csrfToken: data.csrfToken, screenName: data.screenName, siteTitle: data.siteTitle }, title);
}
