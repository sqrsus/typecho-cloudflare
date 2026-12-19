import { escapeHtml } from "@typecho-cloudflare/core";

/**
 * Render stored comment text as safe HTML.
 *
 * Comment bodies are stored verbatim (so admins can edit the original text),
 * therefore every output path must treat them as untrusted plain text: escape
 * all HTML characters first, then re-introduce `<br />` for line breaks only.
 */
export function renderCommentHtml(raw: string): string {
  return escapeHtml(raw).replace(/\r\n?|\n/g, "<br />");
}
