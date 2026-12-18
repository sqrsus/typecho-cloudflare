import { escapeHtml } from "@typecho-cloudflare/core";

export interface PreviewPageData {
  siteTitle: string;
  title: string;
  bodyHtml: string;
}

export function renderPreviewPage(data: PreviewPageData): string {
  return `<!DOCTYPE HTML>
<html lang="zh-CN">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="robots" content="noindex, nofollow">
        <title>预览：${escapeHtml(data.title)} - ${escapeHtml(data.siteTitle)}</title>
        <style>
            body { margin: 0; padding: 24px; font: 16px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: #333; background: #fff; }
            .preview-bar { max-width: 820px; margin: 0 auto 24px; padding: 10px 14px; background: #f6f8fa; border: 1px solid #e1e4e8; border-radius: 6px; color: #666; font-size: 13px; }
            article { max-width: 820px; margin: 0 auto; }
            article h1 { font-size: 1.9em; line-height: 1.3; margin: 0 0 1em; }
            img { max-width: 100%; height: auto; }
            pre { overflow: auto; padding: 12px; background: #f6f8fa; border-radius: 6px; }
            blockquote { margin: 1em 0; padding-left: 1em; border-left: 4px solid #e1e4e8; color: #666; }
            code { background: #f6f8fa; padding: 0.1em 0.3em; border-radius: 3px; }
            table { border-collapse: collapse; }
            th, td { border: 1px solid #e1e4e8; padding: 6px 10px; }
        </style>
    </head>
    <body>
        <div class="preview-bar">预览模式：内容尚未保存，关闭页面即可放弃。${escapeHtml(data.siteTitle)}</div>
        <article>
            <h1>${escapeHtml(data.title)}</h1>
            ${data.bodyHtml}
        </article>
    </body>
</html>`;
}
