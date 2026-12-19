import { escapeHtml } from "@typecho-cloudflare/core";
import { adminNav, pageTitle } from "./admin-shell";

export interface AdminPageOptions {
  csrfToken: string;
  screenName: string;
  siteTitle: string;
  active?: string;
}

interface AdminDocumentData extends AdminPageOptions {
  body: string;
}

export function adminDocument(data: AdminDocumentData, title: string): string {
  return `<!DOCTYPE HTML>
<html><head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>${escapeHtml(title)} - ${escapeHtml(data.siteTitle)} - Powered by Typecho</title>
    <meta name="robots" content="noindex, nofollow">
    <link rel="stylesheet" href="/admin/css/normalize.css">
    <link rel="stylesheet" href="/admin/css/grid.css">
    <link rel="stylesheet" href="/admin/css/style.css">
</head><body>
    ${adminNav(data.screenName)}
    <main class="main"><div class="body container">
        ${pageTitle(title)}
        ${data.body}
    </div></main>
    <script src="/admin/js/jquery.js"></script>
    <script src="/admin/js/typecho.js"></script>
</body></html>`;
}

/** Shared placeholder layout for admin pages that are intentionally read-only. */
export function renderAdminPlaceholder(data: AdminPageOptions, title: string, message: string): string {
  return adminDocument(
    {
      ...data,
      body: `<div class="message notice"><ul><li>${escapeHtml(message)}</li></ul></div>
        <div class="row typecho-page-main"><div class="col-mb-12">
            <p class="description">该功能在当前 Cloudflare 免费版移植中为只读占位页面，相关控件已禁用。</p>
        </div></div>`,
      ...data,
    },
    title,
  );
}

export function renderProfilePage(data: AdminPageOptions & {
  user: { screenName: string; name: string; mail: string; url: string };
  postsNum: number;
  commentsNum: number;
  categoriesNum: number;
  logged: string;
  notices: Array<{ kind: "success" | "notice" | "error"; message: string }>;
  options: { markdown: boolean; autoSave: boolean; defaultAllowComment: boolean; defaultAllowPing: boolean; defaultAllowFeed: boolean; xmlrpcMarkdown: boolean };
}): string {
  const uid = encodeURIComponent(data.csrfToken);
  const notices = data.notices
    .map((notice) => `<div class="message ${notice.kind === "error" ? "error" : "notice"}"><ul><li>${escapeHtml(notice.message)}</li></ul></div>`)
    .join("");
  const body = `${notices}
    <div class="row typecho-page-main">
        <div class="col-mb-12 col-tb-3">
            <p><img class="profile-avatar" src="https://secure.gravatar.com/avatar/?s=220&amp;d=mm&amp;r=G" alt="${escapeHtml(data.user.screenName)}" /></p>
            <h2>${escapeHtml(data.user.screenName)}</h2>
            <p>${escapeHtml(data.user.name)}</p>
            <p>目前有 <em>${data.postsNum}</em> 篇日志, 并有 <em>${data.commentsNum}</em> 条关于你的评论在 <em>${data.categoriesNum}</em> 个分类中.</p>
            <p>最后登录: ${escapeHtml(data.logged)}</p>
        </div>
        <div class="col-mb-12 col-tb-6 col-tb-offset-1 typecho-content-panel" role="form">
            <section>
                <h3>个人资料</h3>
                <form action="/action/users-profile?_=${uid}" method="post">
                    <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                    <input type="hidden" name="do" value="profile" />
                    <ul class="typecho-option">
                        <li><label class="typecho-label" for="screenName">昵称</label>
                            <input type="text" id="screenName" name="screenName" class="text" value="${escapeHtml(data.user.screenName)}" />
                            <p class="description">用户昵称可以与用户名不同, 用于前台显示.</p></li>
                        <li><label class="typecho-label" for="url">个人主页地址</label>
                            <input type="text" id="url" name="url" class="text" value="${escapeHtml(data.user.url)}" /></li>
                        <li><label class="typecho-label" for="mail">邮件地址 *</label>
                            <input type="text" id="mail" name="mail" class="text" value="${escapeHtml(data.user.mail)}" /></li>
                        <li><button type="submit" class="btn primary">更新我的档案</button></li>
                    </ul>
                </form>
            </section>
            <section id="writing-option">
                <h3>撰写设置</h3>
                <form action="/action/users-profile?_=${uid}" method="post">
                    <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                    <input type="hidden" name="do" value="options" />
                    <ul class="typecho-option">
                        <li><label class="typecho-label">使用 Markdown 语法编辑和解析内容</label>
                            <label><input type="radio" name="markdown" value="1"${data.options.markdown ? " checked" : ""} /> 打开</label>
                            <label><input type="radio" name="markdown" value="0"${data.options.markdown ? "" : " checked"} /> 关闭</label></li>
                        <li><label class="typecho-label">默认允许</label>
                            <label><input type="checkbox" name="defaultAllow[]" value="comment"${data.options.defaultAllowComment ? " checked" : ""} /> 可以被评论</label>
                            <label><input type="checkbox" name="defaultAllow[]" value="ping"${data.options.defaultAllowPing ? " checked" : ""} /> 可以被引用</label>
                            <label><input type="checkbox" name="defaultAllow[]" value="feed"${data.options.defaultAllowFeed ? " checked" : ""} /> 出现在聚合中</label></li>
                        <li><label><input type="checkbox" name="autoSave" value="1"${data.options.autoSave ? " checked" : ""} /> 自动保存</label></li>
                        <li><button type="submit" class="btn primary">保存设置</button></li>
                    </ul>
                </form>
            </section>
            <section id="change-password">
                <h3>密码修改</h3>
                <form action="/action/users-profile?_=${uid}" method="post">
                    <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                    <input type="hidden" name="do" value="password" />
                    <ul class="typecho-option">
                        <li><label class="typecho-label" for="password">用户密码</label><input type="password" id="password" name="password" class="w-60" /></li>
                        <li><label class="typecho-label" for="confirm">用户密码确认</label><input type="password" id="confirm" name="confirm" class="w-60" /></li>
                        <li><button type="submit" class="btn primary">更新密码</button></li>
                    </ul>
                </form>
            </section>
        </div>
    </div>`;
  return adminDocument({ body, ...data }, "个人设置");
}

export function renderCategoryForm(data: AdminPageOptions & {
  categories: Array<{ mid: number; name: string; slug: string; description: string; parent: number; count: number }>;
  current?: { mid: number; name: string; slug: string; description: string; parent: number };
  parentId: number;
}): string {
  const uid = encodeURIComponent(data.csrfToken);
  const editing = Boolean(data.current);
  const parentOptions = [0, ...data.categories.filter((category) => !data.current || category.mid !== data.current.mid).map((category) => category.mid)]
    .map((mid) => {
      const label = mid === 0 ? "不选择" : data.categories.find((category) => category.mid === mid)?.name ?? "";
      return `<option value="${mid}"${(data.current?.parent ?? data.parentId) === mid ? " selected" : ""}>${escapeHtml(label)}</option>`;
    })
    .join("");
  const body = `<div class="row typecho-page-main" role="form"><div class="col-mb-12 col-tb-6 col-tb-offset-3">
        <form action="/action/metas-category-edit?_=${uid}" method="post">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            <input type="hidden" name="do" value="${editing ? "update" : "insert"}" />
            <input type="hidden" name="mid" value="${data.current?.mid ?? 0}" />
            <ul class="typecho-option">
                <li><label class="typecho-label" for="name">分类名称 *</label><input type="text" id="name" name="name" class="w-100 text" value="${escapeHtml(data.current?.name ?? "")}" /></li>
                <li><label class="typecho-label" for="slug">分类缩略名</label><input type="text" id="slug" name="slug" class="w-100 text" value="${escapeHtml(data.current?.slug ?? "")}" /></li>
                <li><label class="typecho-label" for="parent">父级分类</label><select id="parent" name="parent" class="w-100">${parentOptions}</select></li>
                <li><label class="typecho-label" for="description">分类描述</label><textarea id="description" name="description" class="w-100" rows="3">${escapeHtml(data.current?.description ?? "")}</textarea></li>
                <li><button type="submit" class="btn primary">${editing ? "编辑分类" : "增加分类"}</button></li>
            </ul>
        </form>
    </div></div>`;
  return adminDocument({ body, ...data }, editing ? "编辑分类" : "新增分类");
}

export function renderCategoriesPage(data: AdminPageOptions & {
  categories: Array<{ mid: number; name: string; slug: string; count: number; parent: number }>;
  defaultCategory: number;
}): string {
  const uid = encodeURIComponent(data.csrfToken);
  const rows = data.categories
    .map(
      (category) => `<tr id="mid-${category.mid}">
        <td><input type="checkbox" value="${category.mid}" name="mid[]" /></td>
        <td><a href="/admin/category.php?mid=${category.mid}">${escapeHtml(category.name)}</a> <a href="/category/${encodeURIComponent(category.slug)}/"><i class="i-exlink"></i></a></td>
        <td>${category.parent > 0 ? `父级 #${category.parent}` : ""}</td>
        <td>${escapeHtml(category.slug)}</td>
        <td>${data.defaultCategory === category.mid ? "默认" : `<button type="submit" form="default-category-form" name="mid" value="${category.mid}" class="btn btn-xs btn-link">默认</button>`}</td>
        <td>${category.count}</td>
    </tr>`,
    )
    .join("");
  const body = `<div class="row typecho-page-main manage-metas"><div class="col-mb-12" role="main">
        <div class="typecho-list-operate"><div class="search"><a href="/admin/category.php">新增分类</a></div></div>
        <form method="post" name="manage_categories" class="operate-form">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            <table class="typecho-list-table"><thead><tr><th></th><th>名称</th><th>父级</th><th>缩略名</th><th></th><th>文章数</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="6" class="none">没有任何分类</td></tr>'}</tbody></table>
        </form>
        <form id="default-category-form" method="post" action="/action/metas-category-edit" style="display:none">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            <input type="hidden" name="do" value="default" />
        </form>
    </div></div>`;
  return adminDocument({ body, ...data }, "管理分类");
}

export function renderTagsPage(data: AdminPageOptions & {
  tags: Array<{ mid: number; name: string; slug: string; count: number }>;
  current?: { mid: number; name: string; slug: string };
}): string {
  const uid = encodeURIComponent(data.csrfToken);
  const editing = Boolean(data.current);
  const tags = data.tags
    .map(
      (tag) => `<li id="the-tag-${tag.mid}">
        <input type="checkbox" value="${tag.mid}" name="mid[]" />
        <span>${escapeHtml(tag.name)}</span>
        <a class="tag-edit-link" href="/admin/manage-tags.php?mid=${tag.mid}"><i class="i-edit"></i></a>
    </li>`,
    )
    .join("");
  const body = `<div class="row typecho-page-main manage-metas">
        <div class="col-mb-12 col-tb-8" role="main">
            <form method="post" name="manage_tags" class="operate-form">
                <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                <ul class="typecho-list-notable tag-list">${tags || '<li class="none">没有任何标签</li>'}</ul>
            </form>
        </div>
        <div class="col-mb-12 col-tb-4" role="form">
            <form action="/action/metas-tag-edit?_=${uid}" method="post">
                <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                <input type="hidden" name="do" value="${editing ? "update" : "insert"}" />
                <input type="hidden" name="mid" value="${data.current?.mid ?? 0}" />
                <ul class="typecho-option">
                    <li><label class="typecho-label" for="name">标签名称 *</label><input type="text" id="name" name="name" class="w-100 text" value="${escapeHtml(data.current?.name ?? "")}" /></li>
                    <li><label class="typecho-label" for="slug">标签缩略名</label><input type="text" id="slug" name="slug" class="w-100 text" value="${escapeHtml(data.current?.slug ?? "")}" /></li>
                    <li><button type="submit" class="btn primary">${editing ? "编辑标签" : "增加标签"}</button></li>
                </ul>
            </form>
        </div>
    </div>`;
  return adminDocument({ body, ...data }, "管理标签");
}

export function renderThemesPage(data: AdminPageOptions & {
  themes: Array<{ name: string; title: string; author: string; version: string; description: string; active: boolean; screen: string }>;
}): string {
  const uid = encodeURIComponent(data.csrfToken);
  const rows = data.themes
    .map(
      (theme) => `<tr id="theme-${theme.name}" class="${theme.active ? "current" : ""}">
        <td valign="top"><img src="${escapeHtml(theme.screen)}" alt="${escapeHtml(theme.name)}" /></td>
        <td valign="top"><h3>${escapeHtml(theme.title || theme.name)}</h3>
            <cite>作者: ${escapeHtml(theme.author)} &nbsp;&nbsp;版本: ${escapeHtml(theme.version)}</cite>
            <p>${escapeHtml(theme.description)}</p>
            ${theme.active ? "" : `<p><a class="activate" href="/action/themes-edit?change=${encodeURIComponent(theme.name)}&amp;_=${uid}">启用</a></p>`}
        </td>
    </tr>`,
    )
    .join("");
  const body = `<ul class="typecho-option-tabs fix-tabs">
        <li class="current"><a href="/admin/themes.php">可以使用的外观</a></li>
        <li><a href="/admin/theme-editor.php">编辑当前外观</a></li>
        <li><a href="/admin/options-theme.php">设置外观</a></li>
    </ul>
    <div class="row typecho-page-main" role="main"><div class="col-mb-12">
        <table class="typecho-list-table typecho-theme-list"><thead><th>截图</th><th>详情</th></thead><tbody>${rows}</tbody></table>
    </div></div>`;
  return adminDocument({ body, ...data }, "可以使用的外观");
}

export interface OptionField {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "select" | "radio" | "checkbox";
  value: string;
  options?: Array<{ value: string; label: string }>;
  description?: string;
  /** Optional grouping label; consecutive fields with the same group render as one tab/section. */
  group?: string;
}

function renderOptionFieldLi(field: OptionField): string {
  const id = `field-${field.name}`;
  let control = "";
  if (field.type === "text" || field.type === "number") {
    control = `<input type="${field.type === "number" ? "number" : "text"}" id="${id}" name="${field.name}" class="w-100 text" value="${escapeHtml(field.value)}" />`;
  } else if (field.type === "textarea") {
    control = `<textarea id="${id}" name="${field.name}" class="w-100" rows="3">${escapeHtml(field.value)}</textarea>`;
  } else if (field.type === "select") {
    control = `<select id="${id}" name="${field.name}" class="w-100">${(field.options ?? [])
      .map((option) => `<option value="${escapeHtml(option.value)}"${option.value === field.value ? " selected" : ""}>${escapeHtml(option.label)}</option>`)
      .join("")}</select>`;
  } else if (field.type === "radio") {
    control = (field.options ?? [])
      .map(
        (option) => `<label><input type="radio" name="${field.name}" value="${escapeHtml(option.value)}"${option.value === field.value ? " checked" : ""} /> ${escapeHtml(option.label)}</label>`,
      )
      .join(" ");
  } else {
    const selected = new Set(field.value.split(","));
    control = (field.options ?? [])
      .map(
        (option) => `<label><input type="checkbox" name="${field.name}[]" value="${escapeHtml(option.value)}"${selected.has(option.value) ? " checked" : ""} /> ${escapeHtml(option.label)}</label>`,
      )
      .join(" ");
  }
  return `<li><label class="typecho-label" for="${id}">${escapeHtml(field.label)}</label>${control}${field.description ? `<p class="description">${escapeHtml(field.description)}</p>` : ""}</li>`;
}

export function renderOptionsPage(data: AdminPageOptions & { action: string; fields: OptionField[]; tabs: Array<{ label: string; href: string; current: boolean }> }): string {
  const uid = encodeURIComponent(data.csrfToken);
  const tabs = data.tabs
    .map((tab) => `<li${tab.current ? ' class="current"' : ""}><a href="${escapeHtml(tab.href)}">${escapeHtml(tab.label)}</a></li>`)
    .join("");
  const groups: Array<{ name: string; fields: OptionField[] }> = [];
  for (const field of data.fields) {
    const name = field.group ?? "";
    const last = groups[groups.length - 1];
    if (!name || !last || last.name !== name) groups.push({ name, fields: [field] });
    else last.fields.push(field);
  }
  const namedGroups = groups.filter((group) => group.name.length > 0);
  const ungrouped = groups.filter((group) => group.name.length === 0).flatMap((group) => group.fields);
  let fieldHtml = "";
  let groupNav = "";
  if (namedGroups.length > 0) {
    const navItems = namedGroups
      .map(
        (group, index) =>
          `<li${index === 0 ? ' class="current"' : ""}><a href="javascript:;" data-group-tab="${index}" onclick="var w=document.getElementById('optionsGroupWrap');if(!w)return;w.querySelectorAll('#optionsGroupTabs li').forEach(function(n){n.classList.remove('current');});this.parentNode.classList.add('current');w.querySelectorAll('[data-group-panel]').forEach(function(p){p.style.display=p.getAttribute('data-group-panel')===String(${index})?'':'none';});return false;">${escapeHtml(group.name)}</a></li>`,
      )
      .join("");
    groupNav = `<ul class="typecho-option-tabs fix-tabs" id="optionsGroupTabs">${navItems}</ul>`;
    const panels = namedGroups
      .map(
        (group, index) =>
          `<ul class="typecho-option" data-group-panel="${index}"${index === 0 ? "" : ' style="display:none"'}><li><h3>${escapeHtml(group.name)}</h3></li>${group.fields.map(renderOptionFieldLi).join("")}</ul>`,
      )
      .join("");
    fieldHtml = `<div id="optionsGroupWrap">${panels}</div>`;
    if (ungrouped.length > 0) {
      fieldHtml = `<ul class="typecho-option">${ungrouped.map(renderOptionFieldLi).join("")}</ul>${fieldHtml}`;
    }
  } else {
    fieldHtml = `<ul class="typecho-option">${data.fields.map(renderOptionFieldLi).join("")}</ul>`;
  }
  const body = `<ul class="typecho-option-tabs">${tabs}</ul>
    <div class="row typecho-page-main" role="form"><div class="col-mb-12 col-tb-8 col-tb-offset-2">
        <form action="${escapeHtml(data.action)}?_=${uid}" method="post">
            <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
            ${groupNav}
            ${fieldHtml}
            <ul class="typecho-option"><li><button type="submit" class="btn primary">保存设置</button></li></ul>
        </form>
    </div></div>`;
  return adminDocument({ body, ...data }, data.siteTitle);
}
