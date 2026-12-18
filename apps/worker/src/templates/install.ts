import { escapeHtml } from "@typecho-cloudflare/core";

export interface InstallTemplateData {
  csrfToken: string;
  siteUrl: string;
  userName: string;
  userMail: string;
  fieldErrors: Record<string, string>;
  formError?: string;
}

export function renderInstallPage(data: InstallTemplateData): string {
  const errorFor = (name: string): string => {
    const message = data.fieldErrors[name];
    return message ? `<p class="message error">${escapeHtml(message)}</p>` : "";
  };
  const formError = data.formError
    ? `<div class="message error"><ul><li>${escapeHtml(data.formError)}</li></ul></div>`
    : "";

  return `<!DOCTYPE HTML>
<html>
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>Typecho 安装程序</title>
    <link rel="stylesheet" type="text/css" href="/admin/css/normalize.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/grid.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/style.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/install.css" />
    <script src="/admin/js/jquery.js"></script>
</head>
<body>
    <div class="body container">
        <h1><a href="https://typecho.org" target="_blank" rel="noopener noreferrer" class="i-logo">Typecho</a></h1>
        <div class="row typecho-page-main">
            <div class="col-mb-12 col-tb-8 col-tb-offset-2">
                <div class="typecho-page-title">
                    <h2>创建您的管理员帐号</h2>
                </div>
                ${formError}
                <form autocomplete="off" action="/install" method="post" id="install-form">
                    <input type="hidden" name="_" value="${escapeHtml(data.csrfToken)}" />
                    <ul class="typecho-option">
                        <li>
                            <label class="typecho-label" for="userUrl">网站地址</label>
                            <input autocomplete="new-password" type="text" name="userUrl" id="userUrl" class="text" value="${escapeHtml(data.siteUrl)}" />
                            <p class="description">这是程序自动匹配的网站路径, 如果不正确请修改它</p>
                            ${errorFor("userUrl")}
                        </li>
                    </ul>
                    <ul class="typecho-option">
                        <li>
                            <label class="typecho-label" for="userName">用户名</label>
                            <input autocomplete="new-password" type="text" name="userName" id="userName" class="text" value="${escapeHtml(data.userName)}" />
                            <p class="description">请填写您的用户名</p>
                            ${errorFor("userName")}
                        </li>
                    </ul>
                    <ul class="typecho-option">
                        <li>
                            <label class="typecho-label" for="userPassword">登录密码</label>
                            <input type="password" name="userPassword" id="userPassword" class="text" autocomplete="new-password" />
                            <p class="description">请填写您的登录密码, 至少 8 个字符</p>
                            ${errorFor("userPassword")}
                        </li>
                    </ul>
                    <ul class="typecho-option">
                        <li>
                            <label class="typecho-label" for="userMail">邮件地址</label>
                            <input autocomplete="new-password" type="text" name="userMail" id="userMail" class="text" value="${escapeHtml(data.userMail)}" />
                            <p class="description">请填写一个您的常用邮箱</p>
                            ${errorFor("userMail")}
                        </li>
                    </ul>
                    <ul class="typecho-option typecho-option-submit">
                        <li>
                            <button type="submit" class="btn primary">开始安装 &raquo;</button>
                        </li>
                    </ul>
                </form>
            </div>
        </div>
    </div>
</body>
</html>`;
}

export interface InstallSuccessData {
  userName: string;
  password: string;
  loginUrl: string;
  siteUrl: string;
}

export function renderInstallSuccess(data: InstallSuccessData): string {
  return `<!DOCTYPE HTML>
<html>
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>Typecho 安装程序</title>
    <link rel="stylesheet" type="text/css" href="/admin/css/normalize.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/grid.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/style.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/install.css" />
</head>
<body>
    <div class="body container">
        <h1><a href="https://typecho.org" target="_blank" rel="noopener noreferrer" class="i-logo">Typecho</a></h1>
        <div id="success" class="row typecho-page-main fresh">
            <div class="col-mb-12 col-tb-8 col-tb-offset-2">
                <div class="typecho-page-title">
                    <h2>安装成功</h2>
                </div>
                <div id="typecho-welcome">
                    <p class="fresh-word">
                        您的用户名是: <strong class="warning" id="success-user">${escapeHtml(data.userName)}</strong><br>
                        您的密码是: <strong class="warning" id="success-password">${escapeHtml(data.password)}</strong>
                    </p>
                    <ul>
                        <li><a id="login-url" href="${escapeHtml(data.loginUrl)}">点击这里访问您的控制面板</a></li>
                        <li><a id="site-url" href="${escapeHtml(data.siteUrl)}">点击这里查看您的 Blog</a></li>
                    </ul>
                    <p>希望您能尽情享用 Typecho 带来的乐趣!</p>
                </div>
            </div>
        </div>
    </div>
</body>
</html>`;
}

export function renderInstallLocked(): string {
  return `<!DOCTYPE HTML>
<html>
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <title>Typecho 安装程序</title>
    <link rel="stylesheet" type="text/css" href="/admin/css/normalize.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/grid.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/style.css" />
    <link rel="stylesheet" type="text/css" href="/admin/css/install.css" />
</head>
<body>
    <div class="body container">
        <h1><a href="https://typecho.org" target="_blank" rel="noopener noreferrer" class="i-logo">Typecho</a></h1>
        <div class="row typecho-page-main">
            <div class="col-mb-12 col-tb-8 col-tb-offset-2">
                <div class="typecho-page-title">
                    <h2>安装程序已锁定</h2>
                </div>
                <div class="message error">
                    <ul><li>本网站已经完成安装，安装入口已永久关闭。</li></ul>
                </div>
                <p><a href="/">返回首页</a> &bull; <a href="/admin/login.php">登录控制面板</a></p>
            </div>
        </div>
    </div>
</body>
</html>`;
}
