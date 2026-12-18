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
  fields: Array<{ name: string; type: string; value: string }>;
  attachments: Array<{ cid: number; title: string; url: string; isImage: boolean; sizeLabel: string }>;
  pages: Array<{ cid: number; title: string }>;
  parent: number;
  order: number;
  template: string;
  autoSave: boolean;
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
  const token = encodeURIComponent(data.csrfToken);
  const cid = row?.cid ?? 0;

  const fieldRows = data.fields.map((field) => `<li class="field-row" data-type="${escapeHtml(field.type)}">
        <input type="text" class="text field-name" value="${escapeHtml(field.name)}" readonly="readonly" />
        <input type="text" class="text field-value" name="fields[${escapeHtml(field.type)}:${escapeHtml(field.name)}]" value="${escapeHtml(field.value)}" />
    </li>`).join("");
  const blankFieldRows = Array.from({ length: 3 }, () => `<li class="field-row" data-type="str">
        <input type="text" class="text field-name" placeholder="字段名" />
        <input type="text" class="text field-value" placeholder="字段值" />
    </li>`).join("");

  const attachments = data.attachments.map((attachment) => `<li class="attachment-item">
        ${attachment.isImage ? `<img src="${escapeHtml(attachment.url)}" alt="" class="attachment-thumb" />` : ""}
        <span class="attachment-title">${escapeHtml(attachment.title)}</span>
        <span class="description">${escapeHtml(attachment.sizeLabel)}</span>
        <button type="button" class="btn btn-xs btn-insert-media" data-url="${escapeHtml(attachment.url)}" data-title="${escapeHtml(attachment.title)}" data-image="${attachment.isImage ? "1" : "0"}">插入</button>
    </li>`).join("");

  const pagePanels = data.kind === "page" ? `
                    <section class="typecho-post-option"><label for="parent" class="typecho-label">父级页面</label>
                        <p><select id="parent" name="parent" class="w-100">
                            <option value="0"${data.parent === 0 ? " selected" : ""}>不选择</option>
                            ${data.pages.map((page) => `<option value="${page.cid}"${data.parent === page.cid ? " selected" : ""}>${escapeHtml(page.title)}</option>`).join("")}
                        </select></p></section>
                    <section class="typecho-post-option"><label for="order" class="typecho-label">排序</label>
                        <p><input type="number" id="order" name="order" class="text-s" value="${data.order}" /></p></section>
                    <section class="typecho-post-option"><label for="template" class="typecho-label">自定义模板</label>
                        <p><input type="text" id="template" name="template" class="w-100 text" value="${escapeHtml(data.template)}" placeholder="例如 page-custom" /></p>
                        <p class="description">模板文件名由主题决定；当前内置主题不读取该字段，仅做保存。</p></section>` : "";

  const mediaPanel = data.kind === "post" ? `
                    <section class="typecho-post-option">
                        <label class="typecho-label">附件</label>
                        ${attachments ? `<ul class="attachment-list">${attachments}</ul>` : `<p class="description">暂无附件。</p>`}
                        <form id="upload-form" action="/action/upload?_=${token}" method="post" enctype="multipart/form-data">
                            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                            <input type="hidden" name="cid" value="${cid}" />
                            <p><input type="file" name="file" /></p>
                            <p><button type="submit" class="btn btn-xs">上传附件</button></p>
                        </form>
                        ${cid === 0 ? `<p class="description">文章保存前上传的附件不会自动关联，可在“管理 → 文件”中手动关联。</p>` : `<p class="description">上传后自动关联到当前文章。</p>`}
                    </section>` : "";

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
        <style>
            .attachment-list { list-style: none; margin: 0 0 10px; padding: 0; }
            .attachment-item { display: flex; align-items: center; gap: 6px; padding: 4px 0; border-bottom: 1px solid #eee; }
            .attachment-thumb { width: 32px; height: 32px; object-fit: cover; }
            .attachment-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .field-row { display: flex; gap: 6px; margin-bottom: 6px; }
            .field-row .field-name { width: 40%; }
            .field-row .field-value { width: 60%; }
            #autosave-notice { display: none; }
        </style>
    </head>
    <body class="write-${data.kind}">
        ${nav}
        <main class="main"><div class="body container">
            <div class="typecho-page-title"><h2>${l.title}</h2><a href="/admin/manage-${data.kind}s.php">${l.manage}</a></div>
            <div id="autosave-notice" class="message notice"><ul><li>发现自动保存的内容。
                <button type="button" class="btn btn-xs" id="restore-autosave">恢复</button>
                <button type="button" class="btn btn-xs" id="discard-autosave">丢弃</button></li></ul></div>
            <form class="row typecho-page-main typecho-post-area" action="${escapeHtml(action)}" method="post" name="write_${data.kind}" id="write-form">
                <div class="col-mb-12 col-tb-9" role="main">
                    <p class="title"><label for="title" class="sr-only">标题</label>
                        <input type="text" id="title" name="title" autocomplete="off" value="${escapeHtml(row?.title ?? "")}" placeholder="标题" class="w-100 text title" /></p>
                    <p class="mono url-slug"><label for="slug" class="sr-only">网址缩略名</label>
                        ${escapeHtml(l.prefix)}<input type="text" id="slug" name="slug" autocomplete="off" value="${escapeHtml(row?.slug ?? "")}" class="mono" /></p>
                    <p><label for="text" class="sr-only">文章内容</label>
                        <textarea style="height: ${data.editorSize}px" autocomplete="off" id="text" name="text" class="w-100 mono">${escapeHtml(data.sourceText)}</textarea></p>
                    <p class="submit"><span class="right">
                        <input type="hidden" name="do" value="publish" />
                        <input type="hidden" name="cid" value="${cid}" />
                        <input type="hidden" name="markdown" value="1" />
                        <button type="button" class="btn" id="btn-preview">预览</button>
                        <button type="submit" name="do" value="save" class="btn" id="btn-save">保存草稿</button>
                        <button type="submit" name="do" value="publish" class="btn primary" id="btn-submit">${l.publish}</button>
                    </span></p>
                </div>
                <div id="edit-secondary" class="col-mb-12 col-tb-3" role="complementary">
                    <section class="typecho-post-option"><label for="date" class="typecho-label">发布日期</label>
                        <p><input class="typecho-date w-100" type="text" name="date" id="date" autocomplete="off" value="${escapeHtml(data.dateValue)}" /></p></section>
                    ${pagePanels}
                    ${data.kind === "post" ? `<section class="typecho-post-option category-option"><label class="typecho-label">分类</label><ul>
                        ${data.categories.map((category) => `<li><input type="checkbox" id="category-${category.mid}" value="${category.mid}" name="category[]"${selected.includes(category.mid) ? ' checked="true"' : ""} /><label for="category-${category.mid}">${escapeHtml(category.name)}</label></li>`).join("")}
                    </ul></section>
                    <section class="typecho-post-option"><label for="tags" class="typecho-label">标签</label>
                        <p><input id="tags" name="tags" type="text" value="${escapeHtml(data.tagsValue)}" class="w-100 text" /></p></section>
                    ${mediaPanel}` : ""}
                    <details id="advance-panel" open><summary class="btn btn-xs">高级选项 <i class="i-caret-down"></i></summary>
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
                    <section class="typecho-post-option">
                        <label class="typecho-label">自定义字段</label>
                        <ul class="field-list" id="field-list">${fieldRows}${blankFieldRows}</ul>
                        <p class="description">字段名留空则不保存；同名重复时以最后一个值为准。</p>
                    </section>
                </div>
            </form>
            <form id="preview-form" action="/action/contents-preview?_=${token}" method="post" target="_blank" style="display:none;">
                <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                <input type="hidden" name="title" value="" />
                <input type="hidden" name="text" value="" />
                <input type="hidden" name="markdown" value="1" />
            </form>
        </div></main>
        <script src="/admin/js/jquery.js"></script>
        <script src="/admin/js/typecho.js"></script>
        <script>
        (function () {
            var form = document.getElementById("write-form");
            var titleInput = document.getElementById("title");
            var textInput = document.getElementById("text");
            var slugInput = document.getElementById("slug");
            var tagsInput = document.getElementById("tags");
            var dateInput = document.getElementById("date");
            var autosaveEnabled = ${data.autoSave ? "true" : "false"};
            var autosaveKey = "typecho:autosave:${data.kind}:${cid > 0 ? cid : "new"}";
            var notice = document.getElementById("autosave-notice");

            function setValue(input, value) {
                if (input && typeof value === "string") input.value = value;
            }

            function currentData() {
                return {
                    title: titleInput ? titleInput.value : "",
                    text: textInput ? textInput.value : "",
                    slug: slugInput ? slugInput.value : "",
                    tags: tagsInput ? tagsInput.value : "",
                    date: dateInput ? dateInput.value : "",
                    ts: Date.now()
                };
            }

            if (autosaveEnabled) {
                try {
                    var saved = window.localStorage.getItem(autosaveKey);
                    if (saved) {
                        var parsed = JSON.parse(saved);
                        var modified = ${row ? row.modified * 1000 : 0};
                        if (parsed && parsed.ts > modified) {
                            notice.style.display = "block";
                            document.getElementById("restore-autosave").addEventListener("click", function () {
                                setValue(titleInput, parsed.title);
                                setValue(textInput, parsed.text);
                                setValue(slugInput, parsed.slug);
                                setValue(tagsInput, parsed.tags);
                                setValue(dateInput, parsed.date);
                                notice.style.display = "none";
                            });
                            document.getElementById("discard-autosave").addEventListener("click", function () {
                                window.localStorage.removeItem(autosaveKey);
                                notice.style.display = "none";
                            });
                        }
                    }
                } catch (error) { /* ignore malformed autosave */ }

                var timer = null;
                var schedule = function () {
                    if (timer) window.clearTimeout(timer);
                    timer = window.setTimeout(function () {
                        try { window.localStorage.setItem(autosaveKey, JSON.stringify(currentData())); } catch (error) { /* storage full */ }
                    }, 1500);
                };
                var inputs = form.querySelectorAll("input[type=text], textarea");
                for (var i = 0; i < inputs.length; i++) inputs[i].addEventListener("input", schedule);
            }

            function syncFields() {
                var rows = document.querySelectorAll("#field-list .field-row");
                for (var r = 0; r < rows.length; r++) {
                    var nameInput = rows[r].querySelector(".field-name");
                    var valueInput = rows[r].querySelector(".field-value");
                    if (!nameInput || !valueInput) continue;
                    var name = nameInput.value.trim();
                    var type = rows[r].getAttribute("data-type") || "str";
                    if (name && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
                        valueInput.setAttribute("name", "fields[" + type + ":" + name + "]");
                    } else {
                        valueInput.removeAttribute("name");
                    }
                }
            }

            form.addEventListener("submit", function () {
                syncFields();
                if (autosaveEnabled) {
                    try { window.localStorage.removeItem(autosaveKey); } catch (error) { /* ignore */ }
                }
            });

            var insertButtons = document.querySelectorAll(".btn-insert-media");
            for (var b = 0; b < insertButtons.length; b++) {
                insertButtons[b].addEventListener("click", function () {
                    var url = this.getAttribute("data-url") || "";
                    var title = this.getAttribute("data-title") || "";
                    var snippet = this.getAttribute("data-image") === "1" ? "![" + title + "](" + url + ")" : "[" + title + "](" + url + ")";
                    if (!textInput) return;
                    var start = textInput.selectionStart || 0;
                    var end = textInput.selectionEnd || 0;
                    textInput.value = textInput.value.slice(0, start) + snippet + textInput.value.slice(end);
                    textInput.selectionStart = textInput.selectionEnd = start + snippet.length;
                    textInput.focus();
                });
            }

            var uploadForm = document.getElementById("upload-form");
            if (uploadForm) {
                uploadForm.addEventListener("submit", function (event) {
                    event.preventDefault();
                    var data = new FormData(uploadForm);
                    fetch(uploadForm.getAttribute("action"), { method: "POST", body: data, credentials: "same-origin" })
                        .then(function (response) { return response.json().catch(function () { return false; }); })
                        .then(function (result) {
                            if (result) { window.location.reload(); }
                            else { window.alert("上传失败，请检查文件类型或大小。"); }
                        })
                        .catch(function () { window.alert("上传失败，请稍后重试。"); });
                });
            }

            var previewButton = document.getElementById("btn-preview");
            if (previewButton) {
                previewButton.addEventListener("click", function () {
                    syncFields();
                    var previewForm = document.getElementById("preview-form");
                    previewForm.querySelector('input[name="title"]').value = titleInput ? titleInput.value : "";
                    previewForm.querySelector('input[name="text"]').value = textInput ? textInput.value : "";
                    previewForm.submit();
                });
            }
        })();
        </script>
    </body>
</html>`;
}
