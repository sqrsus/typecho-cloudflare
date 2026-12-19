# 在 Cloudflare 上运行 Typecho（免费套餐移植版）

这是 [Typecho](https://typecho.org) `1.3.1-rc` 的 Cloudflare Workers 移植版，设计为完全运行在 Cloudflare **免费**套餐之内：

- Workers + 静态资源（无需 Workers 付费版，无需 Workers Cache）
- 一个基于 SQLite 的 Durable Object（`SiteDO`，绑定名 `SITE`）同时充当应用与数据库
- R2 免费额度用于上传文件及后续备份
- 不使用 KV、D1、Queues 或 Workers 付费功能

> **状态：Robes 主题收尾切片。** 安装 → 登录 → 撰写文章/页面 → 内置主题
> （`default`、`classic-22`、`robes`）→ 评论 → R2 上传 → Feed（RSS + Atom 变体）→ 管理后台
> 仪表盘（含实时统计）、撰写/管理（含草稿流程）、个人资料、
> 分类/标签、评论审核、主题与选项页面均已实现并通过测试，
> 同时还包含到 R2 的逻辑备份、恢复、审计日志、缓存失效清单、
> 钩子监听桥接、渲染/内容过滤器钩子分发以及安全响应头。
> Robes 主题按文档裁剪后实现（详见下文“Robes 主题”）。

## 当前可用功能

- **全新安装**（`/install`）：一次性、带 CSRF 保护的初始化，创建唯一管理员、
  默认分类、欢迎文章、关于页面、欢迎评论以及默认选项。
  安装完成后，安装路由将被永久锁定。
- **管理后台认证**：`/admin/login.php`、`POST /action/login`、`/admin/logout.php`。
  - PBKDF2-HMAC-SHA256 密码哈希（`pbkdf2_sha256$<迭代次数>$<盐>$<哈希>`）
  - 签名的 HttpOnly `SameSite=Lax` 会话 Cookie
  - 在进行 KDF 计算前执行登录限流
  - 未认证表单使用与种子 Cookie 绑定的 CSRF 令牌
  - 可选的、防开放重定向的 `referer` 处理
- **内置主题**：`default`、`classic-22` 与 `robes`（Robes 1.1 移植），可通过 管理后台 → 外观
  （`/admin/themes.php`、`GET /action/themes-edit?change=...`）切换。公开路由包括：
  首页、`/archives/:cid/`、`/:slug.html`、`/category/:slug/`、`/tag/:slug/`、`/author/:uid/`、
  `/search/:keywords/`、日期归档、`/attachment/:cid/`、密码保护文章表单、
  嵌套评论以及上一篇/下一篇链接。原始 DOM、类名和样式表链接均予保留。
- **Robes 主题**（`theme:robes` 外观设置，按 5 组 Tab 展示）：
  - 归档页（卡片、置顶、一言、最新/评论排序 Tab、图片网格、分页）、文章/页面页
    （TOC、灯箱、代码复制、上下篇、点赞）、评论（Emoji 面板、嵌套回复）、搜索高亮、
    404（随机推荐 4 篇）与 Robes 公开页的 Cache API 短缓存（`public, max-age=60`）。
  - 文章内图片短代码：`[photo-grid]URL1|URL2|…[/photo-grid]`（1–9 张，生成
    `.photo-grid.gN > .photo-item`）与 `<div class="article-photo-single">URL</div>`
    （生成 `.photo-single`）；仅接受 `http(s)://` 或 `/` 开头的地址，代码块内不转换。
  - 已按文档裁剪：不实现页面模板（关于/友链/友圈/留言板/相册/归档/说说）、
    友链/友圈与任何服务端外呼、单篇浏览量（保留点赞数）、音乐播放器/通知面板、
    动态缩略图（免费档无 Image Resizing，使用 R2 原图 + CSS + 懒加载）。
- **管理后台 UI**：仪表盘、撰写/管理文章与页面、媒体列表、评论审核
  （`/action/comments-edit`）、分类（`/admin/manage-categories.php`、
  `/admin/category.php`、`/action/metas-category-edit`）、标签（`/admin/manage-tags.php`、
  `/action/metas-tag-edit`）、含密码修改的个人资料（`/admin/profile.php`、
  `/action/users-profile`）、主题与主题选项（`/admin/options-theme.php`）、
  常规/讨论/阅读/永久链接选项（`/admin/options-*.php`、
  `/action/options-*`），以及只读占位页面（插件、备份、升级、
  主题编辑器、用户、注册），保留原始管理菜单/CSS 与 CSRF 校验。
- **评论**：`POST /archives/:cid/comment`，包含校验、间隔与白名单/审核
  规则、记忆 Cookie 以及嵌套渲染；评论数保持同步。
- **上传**：`POST /action/upload` 将文件存入 R2 的 `usr/uploads/YYYY/MM/` 下，
  校验扩展名/大小并返回与原始版本兼容的 JSON 响应。媒体通过
  `MEDIA_PUBLIC_URL` 对外提供。
- **Feed**：`/feed/`、`/feed/comments/`、按分类/标签/作者/搜索的 `/feed/`，以及
  `/feed/atom/` 变体，生成 RSS 2.0 / Atom XML 并带有缓存响应头。
- **仪表盘**（`/admin/`）：文章、草稿、页面、评论、待审核
  评论、分类、标签、附件的实时计数，以及最近文章/评论列表。
- **草稿**：“保存草稿”会以 `draft` 状态存储（对公开站点隐藏），可通过
  `/admin/manage-posts.php?status=draft` 管理，并可在稍后从编辑器发布。
- **列表批量操作**：文章/页面/评论/文件列表支持状态筛选标签、全选、批量标记
  （发布/待审核/私密/隐藏）、批量删除、删除垃圾评论；评论行内可直接通过、标记垃圾或删除。
- **评论编辑**：`/admin/manage-comments.php?coid=` 提供单条评论的查看、编辑、
  状态切换、删除以及管理员回复表单。
- **媒体管理**：`/admin/manage-medias.php?cid=` 可查看附件详情、修改标题与归属、
  同扩展名替换文件；删除附件会同步删除 R2 对象（仅限 `usr/uploads/` 前缀，失败时保留数据库记录）。
- **写作增强**：写文章/页面支持自定义字段、页面父级/排序/模板选择（模板字段仅保存，
  内置主题暂不消费）、当前文章附件面板与一键插入 Markdown 链接/图片、
  服务端预览（`POST /action/contents-preview`）以及基于 localStorage 的自动保存与恢复。
- **钩子分发**：`content.render.before/after` 过滤器包裹 Markdown 渲染，
  `render.before/after` 包裹归档/单页 HTML；`content.saved` 驱动缓存失效。
- **Durable Object SQLite 模式**，带仅向前迁移（`schema_version`）以及
  针对选项、用户、内容、元数据、评论、字段和限流的仓储层。
- **钩子扩展点**（`packages/ext`）：仅提供类型化的 `HookRegistry`；没有插件加载器、
  管理 UI 或持久化插件状态。
- **Worker 外壳**：静态资源由 Workers Static Assets 提供；匿名的
  无 Cookie `GET` 响应且带有公共缓存头时，通过 Cache API 缓存；
  私有/管理后台请求绕过缓存。
- **运维密码找回**（除非配置了 `ADMIN_RECOVERY_TOKEN`，否则禁用）。
- **备份/恢复/审计/缓存失效**（受令牌保护的 `/__ops/*`）：
  `POST /__ops/backup`（将带校验和的 JSON 备份写入 R2 的 `backups/`）、`GET /__ops/backup`
  （下载最新或指定名称的备份为 SQL）、`POST /__ops/restore`（从事务性恢复，
  来源为 R2 key 或信封，校验和须通过）、`GET /__ops/audit`（最近的 `audit_log`
  记录）、`GET /__ops/cache-invalidation`（待执行的 Cache API 清除清单）。
  模式迁移 `v2` 新增 `audit_log`。参见 `RUNBOOK.md` 与 `scripts/backup.mjs`。
- **Worker 外壳添加的安全响应头**：`X-Content-Type-Options`、`X-Frame-Options`、
  `Referrer-Policy`、`Permissions-Policy`，以及在 HTTPS 响应上的 HSTS。

## 明确不在范围之内

- 现有 Typecho 数据的迁移/导入、旧版密码哈希兼容、
  PHP 序列化、升级流程、管理后台备份/恢复
- 多用户管理、注册、角色/权限矩阵（仅单管理员；
  多用户页面将作为只读占位页，保留原始布局）
- 插件（仅保留 `HookRegistry` 扩展点）
- 评论邮件通知 / SMTP（无邮件代码路径）
- XML-RPC、主题代码编辑器、Workers 付费版、KV、D1、Queues、Workers Cache

## 仓库结构

```
apps/worker/           Cloudflare Worker（src/index.ts）+ SiteDO + Hono 应用 + 模板
  public/              由 Workers Static Assets 提供的静态管理后台/主题资源
  test/                在 Workers 运行时中运行的 Vitest 测试
packages/core/         PBKDF2 密码、签名会话/CSRF、HTML 转义
packages/ext/          预留的 HookRegistry 扩展点
scripts/check-no-eval.mjs  若发布代码中出现运行时 eval/new Function 则失败
```

## 前置条件

- Node.js **>= 22.19**（已用 Node 26.13.1 测试；npm 11）
- Wrangler 通过 devDependencies 在本地安装
- 一个使用免费套餐、且自定义域名已接入 Cloudflare 的 Cloudflare 账户
- 一个用于上传的 R2 存储桶，例如 `typecho-media`，可选地通过自定义域名
  对外暴露，如 `media.<your-domain>`（`MEDIA_PUBLIC_URL`）

## 本地开发

```bash
npm install
cp apps/worker/.dev.vars.example apps/worker/.dev.vars
# 编辑 apps/worker/.dev.vars 并设置一个足够长的随机 SESSION_SECRET
npm run dev
```

然后打开：

- `http://localhost:8787/install` 创建管理员
- `http://localhost:8787/admin/login.php` 登录

R2 存储桶 `typecho-media` 在 `wrangler.jsonc` 中引用。本地开发时
Wrangler 使用本地 R2 模拟；部署前请创建远程存储桶：

```bash
cd apps/worker
npx wrangler r2 bucket create typecho-media
```

## 测试与检查

```bash
npm run check        # 类型检查 + no-eval 扫描 + Vitest（Workers 运行时）
npm test             # 仅 Vitest
npm run typecheck
npm run check:no-eval
npm run deploy       # 在 apps/worker 中执行 wrangler deploy
SITE_URL=https://<site> ADMIN_RECOVERY_TOKEN=... node scripts/backup.mjs  # 触发备份
```

试运行打包检查：

```bash
cd apps/worker
npx wrangler deploy --dry-run --outdir /tmp/typecho-worker-dry
```

### 测试运行时依赖说明

原计划选用 `@cloudflare/vitest-pool-workers@0.23.0`。该包已
弃用/改名，并且固定了一个 2026 年 8 月的 `workerd` 二进制，无法接受本项目的
`compatibility_date: "2026-12-16"`。因此本仓库使用其仍在维护的继任者
`@cloudflare/vitest-plugin@1.13.0`，它附带匹配的 `miniflare@5.20261216.0` /
`workerd@1.20261216.1` 运行时。配置 API：`apps/worker/vitest.config.ts` 中的
`cloudflareTest()` Vite 插件。Vitest 保持 `4.1.12`。

## 部署

```bash
cd apps/worker
npx wrangler secret put SESSION_SECRET          # 足够长的随机值（必需）
npx wrangler secret put ADMIN_RECOVERY_TOKEN    # 可选，启用运维重置端点
npx wrangler r2 bucket create typecho-media     # 仅需一次
npm run deploy
```

在 `wrangler.jsonc` 的 `vars` 中设置 `SITE_URL`（如 `https://example.com`），
可选设置 `MEDIA_PUBLIC_URL`（如 `https://media.example.com`），用于规范 URL 与 R2
媒体链接。若使用 `MEDIA_PUBLIC_URL`，请在 Cloudflare 控制台为 R2 存储桶配置
自定义域名。

请**不要**为此 Worker 启用 Workers Cache；仅使用 Cache API。

## 运维级管理员密码重置

当 `ADMIN_RECOVERY_TOKEN` 被设置为足够长的随机值时，SiteDO 暴露如下端点：

```
POST /__ops/reset-admin
Authorization: Bearer <ADMIN_RECOVERY_TOKEN>
Content-Type: application/json

{"password": "new password at least 8 chars"}
```

该操作会递增已存储的 `sessionVersion`（使所有现有会话失效）、清除登录
限流，并且绝不被缓存。使用后请轮换令牌。未设置该密钥时，
端点返回 404。

## 安全与修改说明

- `apps/worker/public/admin/js/timepicker.js` 已打补丁，移除了用于 `time:*`
  内联属性的运行时 `eval()`；现在使用 `JSON.parse` 解析值，失败时回退为
  原始字符串。参见 `NOTICE.md`。
- PBKDF2-HMAC-SHA256 的迭代次数上限为 **100000**（`DEFAULT_PBKDF2_ITERATIONS` 与
  `PBKDF2_ITERATIONS` 变量），因为 Cloudflare Workers 的生产 WebCrypto 拒绝
  超过 100000 的迭代次数。
- `npm run check:no-eval` 会扫描 `apps/worker/src`、`apps/worker/public`、
  `packages/core/src` 和 `packages/ext/src`，查找 `eval`、`new Function` 和 `Function(`。

## 许可证

派生自 Typecho（GPL-2.0）。参见 `LICENSE.txt` 与 `NOTICE.md`。
