import { escapeHtml } from "@typecho-cloudflare/core";

export interface LoginTemplateData {
  csrfToken: string;
  referer: string;
  siteTitle: string;
  siteUrl: string;
  name: string;
  error?: string;
  statusMessage?: string;
}

/**
 * Port of admin/login.php. Keep the same classes, ids and input names so the
 * original admin styles and Playwright golden comparisons apply.
 */
export function renderLoginPage(data: LoginTemplateData): string {
  const message = data.error
    ? `<div class="message popup error"><ul><li>${escapeHtml(data.error)}</li></ul></div>`
    : data.statusMessage
      ? `<div class="message popup notice"><ul><li>${escapeHtml(data.statusMessage)}</li></ul></div>`
      : "";

  const action = `/action/login?_=${encodeURIComponent(data.csrfToken)}`;

  return `<!DOCTYPE HTML>
<html>
    <head>
        <meta charset="UTF-8">
        <meta name="renderer" content="webkit">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
        <title>登录 - ${escapeHtml(data.siteTitle)} - Powered by Typecho</title>
        <meta name="robots" content="noindex, nofollow">
        <link rel="stylesheet" href="/admin/css/normalize.css">
        <link rel="stylesheet" href="/admin/css/grid.css">
        <link rel="stylesheet" href="/admin/css/style.css">
    </head>
    <body class="body-100">
        ${message}
        <div class="typecho-login-wrap">
            <div class="typecho-login">
                <h1><a href="https://typecho.org" class="i-logo">Typecho</a></h1>
                <form action="${escapeHtml(action)}" method="post" name="login" role="form">
                    <p>
                        <label for="name" class="sr-only">用户名或邮箱</label>
                        <input type="text" id="name" name="name" value="${escapeHtml(data.name)}" placeholder="用户名或邮箱" class="text-l w-100" autofocus />
                    </p>
                    <p>
                        <label for="password" class="sr-only">密码</label>
                        <input type="password" id="password" name="password" class="text-l w-100" placeholder="密码" required />
                    </p>
                    <p class="submit">
                        <button type="submit" class="btn btn-l w-100 primary">登录</button>
                        <input type="hidden" name="referer" value="${escapeHtml(data.referer)}" />
                    </p>
                    <p>
                        <label for="remember">
                            <input type="checkbox" name="remember" class="checkbox" value="1" id="remember" /> 下次自动登录
                        </label>
                    </p>
                </form>
                <p class="more-link">
                    <a href="${escapeHtml(data.siteUrl)}">返回首页</a>
                </p>
            </div>
        </div>
        <script src="/admin/js/jquery.js"></script>
        <script src="/admin/js/jquery-ui.js"></script>
        <script src="/admin/js/typecho.js"></script>
        <script>
            $(document).ready(function () {
                $('#name').focus();
            });
        </script>
    </body>
</html>`;
}

export function renderForbidden(message: string): string {
  return `<!DOCTYPE HTML>
<html><head><meta charset="UTF-8"><title>403 Forbidden</title></head>
<body><h1>403 Forbidden</h1><p>${escapeHtml(message)}</p></body></html>`;
}

export function renderNotFound(): string {
  return `<!DOCTYPE HTML>
<html><head><meta charset="UTF-8"><title>404 Not Found</title></head>
<body><h1>404 Not Found</h1><p>您访问的页面不存在。</p></body></html>`;
}
