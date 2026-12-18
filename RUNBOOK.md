# 运维手册（Cloudflare 免费套餐）

单个 Durable Object `SiteDO`（绑定名 `SITE`，SQLite）持有应用数据库；
媒体和备份存放在绑定为 `MEDIA`（`typecho-media`）的 R2 存储桶中。运维端点
`/__ops/*` 在未设置 `ADMIN_RECOVERY_TOKEN`（>= 16 字符）时禁用，
并且始终要求 `Authorization: Bearer <token>`。

## 1. 管理员密码找回

前提：已配置 `ADMIN_RECOVERY_TOKEN` 密钥
（`npx wrangler secret put ADMIN_RECOVERY_TOKEN`）。

```bash
curl -sS -X POST "https://<site>/__ops/reset-admin" \
  -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"password":"a-new-long-password"}'
```

- 使所有现有会话失效（递增 `sessionVersion`），清除登录限流。
- 向 `audit_log` 写入一条 `admin.password_reset` 记录（`GET /__ops/audit`）。
- 使用后轮换恢复令牌：`npx wrangler secret put ADMIN_RECOVERY_TOKEN`。

## 2. 备份与恢复

创建并校验备份（R2 对象位于 `backups/YYYY/MM/DD/*.json`，带校验和）：

```bash
SITE_URL=https://<site> ADMIN_RECOVERY_TOKEN=... node scripts/backup.mjs dump.sql
```

手动端点：

```bash
# 在 R2 中创建备份
curl -sS -X POST "https://<site>/__ops/backup" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN"
# 列出/查看最新备份并下载 SQL
curl -sS "https://<site>/__ops/backup" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" > dump.sql
# 从 R2 备份 key 恢复（替换数据行前会校验校验和）
curl -sS -X POST "https://<site>/__ops/restore" \
  -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN" -H "Content-Type: application/json" \
  -d '{"key":"backups/2026/12/18/20261218T000000.json"}'
```

恢复是事务性的，并会重新加载内存中的选项；模式版本高于当前运行 Worker 的
备份会被以 409 拒绝。恢复后，请验证首页/Feed 及审计日志
（`GET /__ops/audit?limit=50`）。

## 3. 缓存失效

Worker 外壳将匿名的 `GET` 响应缓存在 `caches.default` 中（Cache API，而非
Workers Cache）。`/admin`、`/install`、`/action/`、`/__ops/`、`/feed` 及评论
端点绕过缓存；任何带有 `Cookie` 请求头的请求也会绕过缓存。
在内容、评论、分类、标签、主题或恢复发生变更后，DO 会记录一份
清单，可在以下地址查看：

```bash
curl -sS "https://<site>/__ops/cache-invalidation" -H "Authorization: Bearer $ADMIN_RECOVERY_TOKEN"
```

公开 HTML 使用较短的 `max-age=60, s-maxage=60` TTL，因此跨 PoP 的陈旧内容
最多保留一分钟。要立即清除当前 PoP，可于部署后以匿名请求访问清单中列出的 URL，
或等待 TTL 过期。

## 4. 回滚与模式兼容性

模式迁移为只追加（`schema_version`，当前为 `v2`，含 `audit_log`）。
备份 JSON 中存储 `schemaVersion`；仅当其模式版本不新于
Worker 时，才允许将备份恢复到较旧的 Worker。回滚步骤：

1. 部署前先做备份（`scripts/backup.mjs`）。
2. 部署新的 Worker；观察错误/审计日志。
3. 如有需要，`npx wrangler deploy` 上一版本（Worker 回滚）——新增的
   模式列/表是追加式的，会被旧代码忽略。
4. 仅在发生错误写入且拥有校验和有效的备份时，才恢复数据。

## 5. 定时备份（可选，免费套餐）

在 `wrangler.jsonc` 中为 Worker 添加 Cloudflare Cron Trigger，并带上令牌调用运维
备份端点，或在任意调度器中运行 `scripts/backup.mjs`。
DO 本身从不运行长时间后台任务；单个备份请求读取少量
Typecho 表并执行一次 R2 `put`。

## 6. 监控与日志规范

- 结构化日志：`schema_migrated`、`SiteDO request failed`、`SiteDO fetch failed`、
  `Cache API put failed`（通过 `console.error`/`console.log` 输出的 JSON）。日志绝不包含
  密码、会话令牌、Cookie 或恢复令牌。
- 审计轨迹：`GET /__ops/audit?limit=N` 返回最近的 `audit_log` 记录
  （`site.installed`、`admin.login`、`admin.login_failed`、`admin.password_reset`、
  `content.saved`、`comment.*`、`category.*`、`tag.*`、`theme.changed`、
  `upload.created|modified`、`backup.created|restored`）。
- 合成探针：`GET /` 应返回 200 以及 `"欢迎使用 Typecho"` 或配置的
  标题；`GET /feed/` 应返回 `application/rss+xml`。
