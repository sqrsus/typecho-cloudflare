import { escapeHtml } from "@typecho-cloudflare/core";

export function adminNav(screenName: string): string {
  return `<header class="typecho-head-nav" role="navigation"><nav><details class="menu-bar"><summary>菜单</summary></details><menu>
    <li><a href="/admin/">控制面板</a></li>
    <li><a href="/admin/write-post.php">撰写</a><menu><li><a href="/admin/write-post.php">写文章</a></li><li><a href="/admin/write-page.php">写页面</a></li><li><a href="/admin/manage-medias.php">上传文件</a></li></menu></li>
    <li><a href="/admin/manage-posts.php">管理</a><menu>
        <li><a href="/admin/manage-posts.php">文章</a></li>
        <li><a href="/admin/manage-pages.php">页面</a></li>
        <li><a href="/admin/manage-comments.php">评论</a></li>
        <li><a href="/admin/manage-categories.php">分类</a></li>
        <li><a href="/admin/manage-tags.php">标签</a></li>
        <li><a href="/admin/manage-medias.php">文件</a></li>
    </menu></li>
    <li><a href="/admin/manage-users.php">用户</a></li>
    <li><a href="/admin/themes.php">外观</a></li>
    <li><a href="/admin/options-general.php">设置</a><menu>
        <li><a href="/admin/options-general.php">基本</a></li>
        <li><a href="/admin/options-discussion.php">评论</a></li>
        <li><a href="/admin/options-reading.php">阅读</a></li>
        <li><a href="/admin/options-permalink.php">永久链接</a></li>
    </menu></li>
    <li><a href="/admin/plugins.php">插件</a></li>
    <li><a href="/admin/profile.php">个人设置</a></li>
    <li class="operate"><a href="/admin/profile.php" class="author" id="screen-name"></a><a class="exit" href="/admin/logout.php">登出</a><a href="/">网站</a></li>
</menu></nav></header>`.replace('id="screen-name"></a>', `>${escapeHtml(screenName)}</a>`);
}

export function pageTitle(title: string): string {
  return `<div class="typecho-page-title"><h2>${escapeHtml(title)}</h2></div>`;
}

export function notice(message: string, kind: "notice" | "error" = "notice"): string {
  return `<div class="message ${kind}"><ul><li>${escapeHtml(message)}</li></ul></div>`;
}
