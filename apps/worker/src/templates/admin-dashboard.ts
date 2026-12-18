import { escapeHtml } from "@typecho-cloudflare/core";

export interface AdminDashboardData {
  title: string;
  screenName: string;
  siteUrl: string;
  logoutUrl: string;
}

/**
 * Minimal authenticated admin landing page for the first vertical slice.
 * Full 1:1 dashboard/nav parity with admin/index.php and admin/menu.php is
 * scheduled for Phase 4; this page already uses the original admin stylesheet.
 */
export function renderAdminDashboard(data: AdminDashboardData): string {
  return `<!DOCTYPE HTML>
<html>
    <head>
        <meta charset="UTF-8">
        <meta name="renderer" content="webkit">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
        <title>控制面板 - ${escapeHtml(data.title)} - Powered by Typecho</title>
        <meta name="robots" content="noindex, nofollow">
        <link rel="stylesheet" href="/admin/css/normalize.css">
        <link rel="stylesheet" href="/admin/css/grid.css">
        <link rel="stylesheet" href="/admin/css/style.css">
    </head>
    <body>
        <div class="body container">
            <div class="row typecho-page-main">
                <div class="col-mb-12">
                    <div class="typecho-page-title">
                        <h2>控制面板</h2>
                    </div>
                    <div class="message notice">
                        <ul>
                            <li>欢迎回来，${escapeHtml(data.screenName)}。核心引擎与登录切片已运行；其余后台页面将按移植计划逐页接入。</li>
                        </ul>
                    </div>
                    <p>
                        <a href="${escapeHtml(data.siteUrl)}">查看站点</a> &bull;
                        <a href="${escapeHtml(data.logoutUrl)}">退出</a>
                    </p>
                </div>
            </div>
        </div>
    </body>
</html>`;
}
