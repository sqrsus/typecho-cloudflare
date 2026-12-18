import { escapeHtml, stripHtml } from "@typecho-cloudflare/core";

/**
 * Small, dependency-free Markdown renderer that runs inside the SiteDO.
 *
 * Workers forbid runtime code generation, so the original PHP Markdown
 * implementation cannot be ported by evaluating scripts at runtime. This
 * renderer covers the Markdown subset used by blog posts/comments:
 * headings, paragraphs, emphasis, links/images, code spans/fences, lists,
 * blockquotes, horizontal rules and hard line breaks. Raw HTML is escaped.
 */

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

function sanitizeUrl(raw: string): string {
  const url = raw.trim();
  if (/^(https?:|mailto:|tel:|\/|#|\.{0,2}\/)/i.test(url)) {
    return url;
  }
  if (/^[a-z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/i.test(url) && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    return url;
  }
  return "#";
}

function renderInline(text: string): string {
  let output = "";
  let i = 0;
  const length = text.length;

  while (i < length) {
    const char = text[i]!;

    // Code span: `code` or ``code``
    if (char === "`") {
      let tickCount = 0;
      while (i + tickCount < length && text[i + tickCount] === "`") tickCount += 1;
      const fence = "`".repeat(tickCount);
      const end = text.indexOf(fence, i + tickCount);
      if (end !== -1) {
        let code = text.slice(i + tickCount, end);
        if (code.startsWith(" ") && code.endsWith(" ") && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        output += `<code>${escapeHtml(code)}</code>`;
        i = end + tickCount;
        continue;
      }
    }

    // Image: ![alt](url "title")
    if (char === "!" && text[i + 1] === "[") {
      const match = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/.exec(text.slice(i));
      if (match) {
        const alt = escapeHtml(match[1] ?? "");
        const src = escapeAttr(sanitizeUrl(match[2] ?? ""));
        const title = match[3] ? ` title="${escapeHtml(match[3])}"` : "";
        output += `<img src="${src}" alt="${alt}"${title} />`;
        i += match[0].length;
        continue;
      }
    }

    // Link: [text](url "title")
    if (char === "[") {
      const match = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/.exec(text.slice(i));
      if (match) {
        const label = renderInline(match[1] ?? "");
        const href = escapeAttr(sanitizeUrl(match[2] ?? ""));
        const title = match[3] ? ` title="${escapeHtml(match[3])}"` : "";
        output += `<a href="${href}"${title}>${label}</a>`;
        i += match[0].length;
        continue;
      }
    }

    // Strong: **text** or __text__
    if ((char === "*" && text[i + 1] === "*") || (char === "_" && text[i + 1] === "_")) {
      const marker = char + char;
      const end = text.indexOf(marker, i + 2);
      if (end > i + 1) {
        output += `<strong>${renderInline(text.slice(i + 2, end))}</strong>`;
        i = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (char === "~" && text[i + 1] === "~") {
      const end = text.indexOf("~~", i + 2);
      if (end > i + 1) {
        output += `<del>${renderInline(text.slice(i + 2, end))}</del>`;
        i = end + 2;
        continue;
      }
    }

    // Emphasis: *text* or _text_
    if (char === "*" || char === "_") {
      const end = text.indexOf(char, i + 1);
      if (end > i + 1 && !/\s/.test(text[i + 1] ?? "")) {
        output += `<em>${renderInline(text.slice(i + 1, end))}</em>`;
        i = end + 1;
        continue;
      }
    }

    // Hard line break: two trailing spaces or backslash followed by newline.
    if (char === "\n") {
      output += "<br />\n";
      i += 1;
      continue;
    }

    // Escape HTML special characters and render autolinks.
    const nextSpecial = text.slice(i).search(/[`!\[*_~<&\n]/);
    if (nextSpecial === -1) {
      output += escapeHtml(text.slice(i));
      break;
    }
    if (nextSpecial > 0) {
      output += escapeHtml(text.slice(i, i + nextSpecial));
      i += nextSpecial;
      continue;
    }
    output += escapeHtml(char);
    i += 1;
  }

  // Collapse a trailing hard break before closing tags is handled by caller.
  return output.replace(/  +\n/g, "<br />\n").replace(/\\\n/g, "<br />\n");
}

interface BlockResult {
  html: string;
  consumed: number;
}

const FENCE_PATTERN = /^```([A-Za-z0-9_+-]*)\s*$/;
const HEADING_PATTERN = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR_PATTERN = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const UL_PATTERN = /^\s{0,3}[-*+]\s+(.*)$/;
const OL_PATTERN = /^\s{0,3}\d+[.)]\s+(.*)$/;

function renderBlocks(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = FENCE_PATTERN.exec(line.trim());
    if (fence) {
      const lang = fence[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i]!.trim() !== "```") {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const langAttr = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      out.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Heading
    const heading = HEADING_PATTERN.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${renderInline(heading[2] ?? "")}</h${level}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_PATTERN.test(line)) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^\s{0,3}>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderBlocks(quoteLines.join("\n"))}</blockquote>`);
      continue;
    }

    // Unordered list
    if (UL_PATTERN.test(line)) {
      const items: string[] = [];
      while (i < lines.length && UL_PATTERN.test(lines[i]!)) {
        const match = UL_PATTERN.exec(lines[i]!);
        items.push(`<li>${renderInline(match?.[1] ?? "")}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (OL_PATTERN.test(line)) {
      const items: string[] = [];
      while (i < lines.length && OL_PATTERN.test(lines[i]!)) {
        const match = OL_PATTERN.exec(lines[i]!);
        items.push(`<li>${renderInline(match?.[1] ?? "")}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph until blank line or another block starter.
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i]!;
      if (
        current.trim() === "" ||
        FENCE_PATTERN.test(current.trim()) ||
        HEADING_PATTERN.test(current) ||
        HR_PATTERN.test(current) ||
        /^\s{0,3}>\s?/.test(current) ||
        UL_PATTERN.test(current) ||
        OL_PATTERN.test(current)
      ) {
        break;
      }
      paragraphLines.push(current);
      i += 1;
    }
    const paragraph = renderInline(paragraphLines.join("\n"));
    out.push(`<p>${paragraph}</p>`);
  }

  return out.join("\n");
}

export function renderMarkdown(markdown: string): string {
  return renderBlocks(markdown);
}

/**
 * AutoP-style rendering for non-Markdown content: escapes raw HTML, treats
 * blank-line separated chunks as paragraphs. Intentionally conservative.
 */
export function renderAutoP(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) return "";
  return normalized
    .split(/\n{2,}/)
    .map((chunk) => `<p>${escapeHtml(chunk).replace(/\n/g, "<br />\n")}</p>`)
    .join("\n");
}

export interface RenderedContent {
  /** Text to store in typecho_contents.text (keeps the markdown marker). */
  text: string;
  /** Pre-rendered HTML stored in typecho_contents.rendered. */
  rendered: string;
  /** Excerpt HTML for lists/feeds. */
  excerpt: string;
  /** Plain-text summary for meta descriptions. */
  plainExcerpt: string;
}

export const MARKDOWN_MARKER = "<!--markdown-->";
export const MORE_MARKER = "<!--more-->";

export function renderContent(rawText: string, markdown: boolean): RenderedContent {
  const source = rawText;
  const rendered = markdown ? renderMarkdown(source) : renderAutoP(source);
  const storedText = markdown ? `${MARKDOWN_MARKER}${source}` : source;
  const { before, hasMore } = splitAtMore(source);
  const excerpt = hasMore
    ? (markdown ? renderMarkdown(before) : renderAutoP(before))
    : buildExcerpt(rendered);
  const plain = stripHtml(excerpt).replace(/\s+/g, " ").trim();
  return {
    text: storedText,
    rendered,
    excerpt,
    plainExcerpt: plain.length > 150 ? `${plain.slice(0, 150)}...` : plain,
  };
}

function buildExcerpt(rendered: string): string {
  const paragraphMatch = /^<p>[\s\S]*?<\/p>/.exec(rendered);
  if (paragraphMatch) {
    return paragraphMatch[0];
  }
  const trimmed = rendered.trim();
  return trimmed.length > 360 ? `${trimmed.slice(0, 360)}...` : trimmed;
}

/** Split raw source at <!--more--> and return { before, after } raw markdown parts. */
export function splitAtMore(source: string): { before: string; after: string; hasMore: boolean } {
  const index = source.indexOf(MORE_MARKER);
  if (index === -1) {
    return { before: source, after: "", hasMore: false };
  }
  return {
    before: source.slice(0, index),
    after: source.slice(index + MORE_MARKER.length),
    hasMore: true,
  };
}

export function excerptFromSource(rawText: string, markdown: boolean): { excerpt: string; hasMore: boolean } {
  const raw = rawText.startsWith(MARKDOWN_MARKER) ? rawText.slice(MARKDOWN_MARKER.length) : rawText;
  const { before, hasMore } = splitAtMore(raw);
  const html = markdown ? renderMarkdown(before) : renderAutoP(before);
  return { excerpt: html, hasMore };
}

export function stripMarkdownMarker(text: string): string {
  return text.startsWith(MARKDOWN_MARKER) ? text.slice(MARKDOWN_MARKER.length) : text;
}

export function truncateText(text: string, maxLength = 100): string {
  const plain = stripHtml(text).replace(/\s+/g, " ").trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength)}...` : plain;
}
