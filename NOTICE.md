# 声明

本仓库是 Typecho `1.3.1-rc`（https://typecho.org）的衍生作品，
依据 GNU 通用公共许可证第 2 版（GPL-2.0）授权。原始
`LICENSE.txt` 位于仓库根目录。

## 内置的第三方及 Typecho 资源

`apps/worker/public/` 下的静态资源复制自 Typecho `1.3.1-rc`
发行版，用于管理后台 UI 及内置主题（`default`、`classic-22`）。
各文件中的版权与许可证声明均予保留。这些资源包括
Typecho 内置的 JavaScript/CSS 库（例如 jQuery、jQuery UI 及相关的
管理后台库）和主题资源；其各自的许可证请参阅每个文件头部的声明
以及上游 Typecho 发行版。

## Robes 主题资源

`apps/worker/public/usr/themes/robes/` 下的 `css/main.css`、`js/main.v2.js`、
`fonts/zql-v3-subset.woff2`、`screenshot.png` 移植自 Robes 1.1 Typecho 主题
（https://robes.xin/ ，主题页脚链接与使用文档 https://robes.xin/1180.html），
作为本项目的第三套内置主题资源按 GPL-2.0 兼容方式随仓库分发，并保留上游署名。
本仓库对其所做的修改：在 `js/main.v2.js` 中移除了排序切换的浏览量（views）分支与
友链在线检测（`api-link-check.php` 服务端/客户端探测）相关代码；其余前端资源为
原样副本。对应的服务端模板与设置渲染（`apps/worker/src/templates/robes.ts` 等）
为本次移植新编写。

## 源代码修改

- **`apps/worker/public/admin/js/timepicker.js`**：上游的 jQuery Timepicker
  插件使用 `eval(attrValue)` 解析 `time:*` 内联数据属性。Cloudflare
  Workers 禁止运行时代码生成，因此改为一个小的
  `JSON.parse(attrValue)` 辅助函数，解析失败时回退为原始字符串值。
  请将 `time:*` 属性按 JSON 值（数字、布尔值、带引号的字符串）格式书写，
  以获得类型化设置。

其余所有静态资源均为未修改的副本。`apps/worker/src`、`apps/worker/test`、
`packages/` 和 `scripts/` 中的 Worker、Durable Object、
仓储层、模板、测试及包，均为本次移植新编写的代码。

## 运行时代码生成

在发布的 Worker 代码、包以及（经上述补丁处理后的）内置静态 JavaScript 中，
均未使用运行时 `eval`、`new Function` 或动态 `Function(...)`。这一点
由 `scripts/check-no-eval.mjs` 通过 `npm run check:no-eval` 强制校验。
