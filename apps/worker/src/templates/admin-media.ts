import { escapeHtml } from "@typecho-cloudflare/core";
import { adminDocument } from "./admin-pages";

export interface MediaEditData {
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  attachment: {
    cid: number;
    title: string;
    name: string;
    key: string;
    type: string;
    mime: string;
    size: number;
    date: string;
    parent: number;
    permalink: string;
    publicUrl: string;
    isImage: boolean;
  };
  parents: Array<{ cid: number; title: string; type: string }>;
}

function sizeLabel(size: number): string {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${size} B`;
}

export function renderMediaEdit(data: MediaEditData): string {
  const token = encodeURIComponent(data.csrfToken);
  const action = `/action/contents-attachment-edit?_=${token}`;
  const item = data.attachment;
  const parentOptions = [{ cid: 0, title: "不关联", type: "" }, ...data.parents]
    .map(
      (parent) =>
        `<option value="${parent.cid}"${parent.cid === item.parent ? " selected" : ""}>${escapeHtml(parent.title)}${parent.type ? `（${parent.type === "page" ? "页面" : "文章"}）` : ""}</option>`,
    )
    .join("");
  const preview = item.isImage
    ? `<p><img src="${escapeHtml(item.publicUrl)}" alt="${escapeHtml(item.title)}" style="max-width: 100%; height: auto;" /></p>`
    : `<p><a href="${escapeHtml(item.publicUrl)}" target="_blank" rel="noopener">下载文件</a></p>`;
  const body = `<div class="row typecho-page-main" role="form"><div class="col-mb-12 col-tb-8 col-tb-offset-2">
      <div class="typecho-post-option">
        ${preview}
        <p><strong>${escapeHtml(item.title)}</strong></p>
        <p class="description">${escapeHtml(item.name)} · ${escapeHtml(item.type)} · ${escapeHtml(sizeLabel(item.size))} · ${escapeHtml(item.date)}</p>
        <p class="description">R2 key: <code>${escapeHtml(item.key)}</code></p>
        <p><a href="${escapeHtml(item.permalink)}" target="_blank" rel="noopener">查看附件页</a></p>
      </div>
      <section class="typecho-post-option">
        <h3>附件信息</h3>
        <form action="${escapeHtml(action)}" method="post">
          <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
          <input type="hidden" name="do" value="update" />
          <input type="hidden" name="cid" value="${item.cid}" />
          <ul class="typecho-option">
            <li><label class="typecho-label" for="title">标题</label><input type="text" id="title" name="title" class="w-100 text" value="${escapeHtml(item.title)}" /></li>
            <li><label class="typecho-label" for="parent">所属内容</label><select id="parent" name="parent" class="w-100">${parentOptions}</select></li>
            <li><button type="submit" class="btn primary">保存附件信息</button>
                <a href="/admin/manage-medias.php" class="btn">返回列表</a></li>
          </ul>
        </form>
      </section>
      <section class="typecho-post-option">
        <h3>替换文件</h3>
        <p class="description">仅允许同扩展名替换，上传上限 20 MB。</p>
        <form id="replace-form" action="/action/upload?_=${token}" method="post" enctype="multipart/form-data">
          <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
          <input type="hidden" name="do" value="modify" />
          <input type="hidden" name="cid" value="${item.cid}" />
          <ul class="typecho-option">
            <li><input type="file" name="file" required /></li>
            <li><button type="submit" class="btn primary">上传并替换</button></li>
          </ul>
        </form>
      </section>
      <section class="typecho-post-option">
        <h3>删除附件</h3>
        <p class="description">删除会同时移除 R2 中的文件，且无法恢复。</p>
        <form action="${escapeHtml(action)}" method="post" id="delete-form">
          <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
          <input type="hidden" name="do" value="delete" />
          <input type="hidden" name="cid" value="${item.cid}" />
          <button type="submit" class="btn" data-confirm="确定删除该附件及其 R2 文件吗？此操作不可恢复。">删除附件</button>
        </form>
      </section>
    </div></div>
    <script>
    (function () {
      var replaceForm = document.getElementById("replace-form");
      if (replaceForm) {
        replaceForm.addEventListener("submit", function (event) {
          event.preventDefault();
          var data = new FormData(replaceForm);
          fetch(replaceForm.getAttribute("action"), { method: "POST", body: data, credentials: "same-origin" })
            .then(function (response) { return response.json().catch(function () { return false; }); })
            .then(function (result) {
              if (result) { window.location.reload(); }
              else { window.alert("替换失败，请检查扩展名或文件大小。"); }
            })
            .catch(function () { window.alert("替换失败，请稍后重试。"); });
        });
      }
      var deleteForm = document.getElementById("delete-form");
      if (deleteForm) {
        deleteForm.addEventListener("submit", function (event) {
          var button = event.submitter;
          if (button && button.getAttribute("data-confirm") && !window.confirm(button.getAttribute("data-confirm"))) {
            event.preventDefault();
          }
        });
      }
    })();
    </script>`;
  return adminDocument({ body, csrfToken: data.csrfToken, screenName: data.screenName, siteTitle: data.siteTitle }, "编辑附件");
}
