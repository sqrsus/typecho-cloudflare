import { escapeHtml } from "@typecho-cloudflare/core";
import type { ContentRecord } from "../db/contents";

export interface AdminWriteData {
  kind: "post" | "page";
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  row?: ContentRecord;
  categories: Array<{ mid: number; name: string }>;
  categoryMids: Record<number, number[]>;
  sourceText: string;
  dateValue: string;
  tagsValue: string;
  editorSize: number;
}

const NAV = `<header class="typecho-head-nav" role="navigation"><nav><details class="menu-bar"><summary>菜单</summary></details><menu>
    <li><a href="/admin/">控制面板</a></li>
    <li><a href="/admin/write-post.php">撰写</a><menu><li><a href="/admin/write-post.php">写文章</a></li><li><a href="/admin/write-page.php">写页面</a></li><li><a href="/admin/manage-medias.php">上传文件</a></li></menu></li>
    <li><a href="/admin/manage-posts.php">管理</a><menu><li><a href="/admin/manage-posts.php">文章</a></li><li><a href="/admin/manage-pages.php">页面</a></li><li><a href="/admin/manage-comments.php">评论</a></li><li><a href="/admin/manage-medias.php">文件</a></li></menu></li>
    <li><a href="/admin/profile.php">个人设置</a></li>
    <li class="operate"><a href="/admin/profile.php" class="author" id="screen-name"></a><a class="exit" href="/admin/logout.php">登出</a><a href="/">网站</a></li>
</menu></nav></header>`;

export function renderAdminWrite(data: AdminWriteData): string {
  const l = data.kind === "post"
    ? { title: "写文章", manage: "管理文章", prefix: "/archives/", publish: "发布文章" }
    : { title: "写页面", manage: "管理页面", prefix: "/", publish: "发布页面" };
  const row = data.row;
  const action = `/action/contents-${data.kind}-edit?_=${encodeURIComponent(data.csrfToken)}`;
  const selected = row ? (data.categoryMids[row.cid] ?? []) : [];
  const checked = (value: boolean) => (value ? ' checked="true"' : "");
  const nav = NAV.replace('id="screen-name"></a>', `>${escapeHtml(data.screenName)}</a>`);

  return `<!DOCTYPE HTML>
<html>
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
        <title>${l.title} - ${escapeHtml(data.siteTitle)} - Powered by Typecho</title>
        <meta name="robots" content="noindex, nofollow">
        <link rel="stylesheet" href="/admin/css/normalize.css">
        <link rel="stylesheet" href="/admin/css/grid.css">
        <link rel="stylesheet" href="/admin/css/style.css">
    </head>
    <body class="write-${data.kind}">
        ${nav}
        <main class="main"><div class="body container">
            <div class="typecho-page-title"><h2>${l.title}</h2><a href="/admin/manage-${data.kind}s.php">${l.manage}</a></div>
            <form class="row typecho-page-main typecho-post-area" action="${escapeHtml(action)}" method="post" name="write_${data.kind}">
                <div class="col-mb-12 col-tb-9" role="main">
                    <p class="title"><label for="title" class="sr-only">标题</label>
                        <input type="text" id="title" name="title" autocomplete="off" value="${escapeHtml(row?.title ?? "")}" placeholder="标题" class="w-100 text title" /></p>
                    <p class="mono url-slug"><label for="slug" class="sr-only">网址缩略名</label>
                        ${escapeHtml(l.prefix)}<input type="text" id="slug" name="slug" autocomplete="off" value="${escapeHtml(row?.slug ?? "")}" class="mono" /></p>
                    <p><label for="text" class="sr-only">文章内容</label>
                        <textarea style="height: ${data.editorSize}px" autocomplete="off" id="text" name="text" class="w-100 mono">${escapeHtml(data.sourceText)}</textarea></p>
                    <p class="submit"><span class="right">
                        <input type="hidden" name="do" value="publish" />
                        <input type="hidden" name="cid" value="${row?.cid ?? 0}" />
                        <input type="hidden" name="markdown" value="1" />
                        <button type="submit" name="do" value="save" class="btn" id="btn-save">保存草稿</button>
                        <button type="submit" name="do" value="publish" class="btn primary" id="btn-submit">${l.publish}</button>
                    </span></p>
                </div>
                <div id="edit-secondary" class="col-mb-12 col-tb-3" role="complementary">
                    <section class="typecho-post-option"><label for="date" class="typecho-label">发布日期</label>
                        <p><input class="typecho-date w-100" type="text" name="date" id="date" autocomplete="off" value="${escapeHtml(data.dateValue)}" /></p></section>
                    ${data.kind === "post" ? `<section class="typecho-post-option category-option"><label class="typecho-label">分类</label><ul>
                        ${data.categories.map((category) => `<li><input type="checkbox" id="category-${category.mid}" value="${category.mid}" name="category[]"${selected.includes(category.mid) ? ' checked="true"' : ""} /><label for="category-${category.mid}">${escapeHtml(category.name)}</label></li>`).join("")}
                    </ul></section>
                    <section class="typecho-post-option"><label for="tags" class="typecho-label">标签</label>
                        <p><input id="tags" name="tags" type="text" value="${escapeHtml(data.tagsValue)}" class="w-100 text" /></p></section>` : ""}
                    <details id="advance-panel"><summary class="btn btn-xs">高级选项 <i class="i-caret-down"></i></summary>
                        <section class="typecho-post-option visibility-option"><label for="visibility" class="typecho-label">公开度</label>
                            <p><select id="visibility" name="visibility">
                                <option value="publish"${(row?.status ?? "publish") === "publish" && !row?.password ? " selected" : ""}>公开</option>
                                <option value="hidden"${row?.status === "hidden" ? " selected" : ""}>隐藏</option>
                                <option value="password"${row?.password ? " selected" : ""}>密码保护</option>
                                <option value="private"${row?.status === "private" ? " selected" : ""}>私密</option>
                                <option value="waiting"${row?.status === "waiting" ? " selected" : ""}>待审核</option>
                            </select></p>
                            <p id="post-password"${row?.password ? "" : ' class="hidden"'}><label for="protect-pwd" class="sr-only">内容密码</label>
                                <input type="text" name="password" id="protect-pwd" class="text-s" value="${escapeHtml(row?.password ?? "")}" size="16" placeholder="内容密码" autocomplete="off" /></p></section>
                        <section class="typecho-post-option allow-option"><label class="typecho-label">权限控制</label><ul>
                            <li><input id="allowComment" name="allowComment" type="checkbox" value="1"${checked(row?.allowComment !== "0")} /><label for="allowComment">允许评论</label></li>
                            <li><input id="allowPing" name="allowPing" type="checkbox" value="1"${checked(row?.allowPing !== "0")} /><label for="allowPing">允许被引用</label></li>
                            <li><input id="allowFeed" name="allowFeed" type="checkbox" value="1"${checked(row?.allowFeed !== "0")} /><label for="allowFeed">允许在聚合中出现</label></li>
                        </ul></section>
                    </details>
                </div>
            </form>
        </div></main>
        <script src="/admin/js/jquery.js"></script>
        <script src="/admin/js/typecho.js"></script>
    </body>
</html>`;
}
