import { escapeHtml, stripHtml } from "@typecho-cloudflare/core";
import type {
  ThemeArchiveData,
  ThemeBaseData,
  ThemeCommentView,
  ThemePagination,
  ThemePostView,
  ThemeSingleData,
} from "./theme";

/**
 * Port of the Robes 1.1 Typecho theme to the Worker template system.
 *
 * The original theme is a set of PHP files composed with `$this->need()`:
 *   index.php / post.php / page.php / 404.php -> header.php + sidebar.php + comments.php + footer.php
 * with presentation toggles from functions.php::themeOption() / themeCSSVars().
 *
 * This module keeps that composition as plain functions over the same view
 * models used by the `default` and `classic-22` themes. Class names, ids, data
 * attributes and stylesheet hooks are preserved verbatim so the shipped
 * css/main.css and js/main.v2.js can be used without modification.
 */

const THEME_ROOT = "/usr/themes/robes/";

/* ───────────────────────────── theme options ───────────────────────────── */

/** Keys mirrored from functions.php::themeConfig(), with their PHP defaults. */
export interface RobesOptions {
  blogName: string;
  logoImage: string;
  footerText: string;
  icpText: string;
  accentColor: string;
  bgColor: string;
  glassBlur: string;
  glassOpacity: string;
  sidebarWidth: string;
  cardStyle: string;
  enablePJAX: string;
  enableLightbox: string;
  showImageCount: string;
  galleryCategoryId: string;
  stickyPostIds: string;
  enableHitokoto: string;
  enableSortTabs: string;
  enableTOC: string;
  darkMode: string;
  showSidebarCategories: string;
  showSidebarTags: string;
  borderRadius: string;
  topbarHeight: string;
  postAvatar: string;
  enablePostNav: string;
  faviconUrl: string;
  ogImage: string;
  orbColor: string;
  orbSize: string;
  enableLinkCheck: string;
  bgSvgLight: string;
  customCSS: string;
  customJS: string;
}

export const ROBES_OPTION_DEFAULTS: RobesOptions = {
  blogName: "",
  logoImage: "",
  footerText: "",
  icpText: "",
  accentColor: "#94c8d8",
  bgColor: "#E0E5EB",
  glassBlur: "20px",
  glassOpacity: "0.45",
  sidebarWidth: "230",
  cardStyle: "social",
  enablePJAX: "1",
  enableLightbox: "1",
  showImageCount: "9",
  galleryCategoryId: "6",
  stickyPostIds: "",
  enableHitokoto: "1",
  enableSortTabs: "1",
  enableTOC: "1",
  darkMode: "auto",
  showSidebarCategories: "1",
  showSidebarTags: "1",
  borderRadius: "medium",
  topbarHeight: "standard",
  postAvatar: "",
  enablePostNav: "1",
  faviconUrl: "",
  ogImage: "",
  orbColor: "",
  orbSize: "",
  enableLinkCheck: "1",
  bgSvgLight: "",
  customCSS: "",
  customJS: "",
};

function readOptions(data: ThemeBaseData): RobesOptions {
  const raw = (data.theme as { robes?: Record<string, unknown> }).robes ?? {};
  const options = { ...ROBES_OPTION_DEFAULTS };
  for (const key of Object.keys(options) as Array<keyof RobesOptions>) {
    const value = raw[key];
    if (typeof value === "string" && value !== "") options[key] = value;
    else if (typeof value === "number") options[key] = String(value);
    else if (typeof value === "boolean") options[key] = value ? "1" : "0";
  }
  return options;
}

function enabled(options: RobesOptions, key: keyof RobesOptions): boolean {
  return options[key] === "1";
}

/* ───────────────────────────── helpers ───────────────────────────── */

function firstChar(value: string): string {
  return Array.from(value.trim())[0] ?? "";
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseHex(hex: string): [number, number, number] | null {
  const value = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function adjustBrightness(hex: string, steps: number): string {
  const rgb = parseHex(hex) ?? [0, 0, 0];
  return `#${rgb.map((part) => clampByte(part + steps).toString(16).padStart(2, "0")).join("")}`;
}

function hexToRGBA(hex: string, alpha: number): string {
  const rgb = parseHex(hex) ?? [0, 0, 0];
  return `rgba(${rgb.join(",")},${alpha})`;
}

/** getExcerpt() in functions.php: strip tags, collapse whitespace, truncate by characters. */
function getExcerpt(content: string, length: number): string {
  const text = stripHtml(content).replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

/** getWordCount() in functions.php: strip tags, remove whitespace, count characters. */
function getWordCount(content: string): number {
  return Array.from(stripHtml(content).replace(/\s+/g, "")).length;
}

/**
 * getPostImages() in functions.php: collect image URLs from rendered content,
 * de-duplicate, drop placeholders and normalise site-prefixed paths.
 */
function getPostImages(content: string, limit: number, siteOrigin: string): string[] {
  const found: string[] = [];
  const patterns = [
    /<img[^>]+src=["']([^"']+)["']/gi,
    /<img[^>]+data-src=["']([^"']+)["']/gi,
    /\[img\]\s*(https?:\/\/[^\s\[\]]+?)\s*\[\/img\]/gi,
    /!\[[^\]]*\]\(([^)]+)\)/g,
    /<a[^>]+href=["']([^"']+?\.(?:jpg|jpeg|png|gif|webp|bmp))["'][^>]*>/gi,
    /https?:\/\/[^\s"'<>)]+\.(?:jpg|jpeg|png|gif|webp|bmp)/gi,
    /\/usr\/uploads\/[^\s"'<>)]+/gi,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) found.push(match[1] ?? match[0]);
  }
  const origin = siteOrigin.replace(/\/+$/, "");
  const cleaned = found
    .filter((url) => !url.startsWith("data:") && !/spacer|blank|placeholder|pixel/i.test(url))
    .map((url) => (origin && url.startsWith(origin) ? url.slice(origin.length) : url));
  const unique = Array.from(new Set(cleaned));
  return limit > 0 ? unique.slice(0, limit) : unique;
}

/** humanTimeDiff() in functions.php. `created` is a Unix timestamp in seconds. */
function humanTimeDiff(created: number, now: number): string {
  const diff = now - created;
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}天前`;
  return new Date(created * 1000).toISOString().slice(0, 10);
}

/** Convert an ISO string back into Unix seconds for the human-time helper. */
function createdSeconds(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
}

function formatYmd(iso: string): string {
  return iso.length >= 10 ? iso.slice(0, 10) : "";
}

function formatCnDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${year}年${month}月${day}日`;
}

const NAV_ICONS: Array<[RegExp, string]> = [
  [/关于|about/i, "fa-user"],
  [/友链|友情链接|link/i, "fa-link"],
  [/留言|留言板|guestbook/i, "fa-envelope"],
  [/相册|photo|gallery/i, "fa-images"],
  [/归档|archive/i, "fa-box-archive"],
  [/朋友圈|动态/i, "fa-rss"],
  [/标签|tag/i, "fa-tags"],
  [/项目|portfolio/i, "fa-code"],
  [/日志|book-open|log/i, "fa-book-open"],
  [/音乐|music/i, "fa-music"],
  [/说说|shuoshuo/i, "fa-comment-dots"],
  [/书签|bookmark/i, "fa-bookmark"],
  [/追剧|movie/i, "fa-film"],
  [/建站|工具/i, "fa-wrench"],
];

function navIcon(title: string): string {
  for (const [pattern, icon] of NAV_ICONS) if (pattern.test(title)) return icon;
  return "fa-file-lines";
}

/* ───────────────────────────── CSS variables ───────────────────────────── */

/** themeCSSVars() in functions.php, emitted as a <style> block in <head>. */
function renderCssVars(options: RobesOptions): string {
  const accent = /^#[0-9a-fA-F]{6}$/.test(options.accentColor) ? options.accentColor : "#94c8d8";
  const bg = /^#[0-9a-fA-F]{6}$/.test(options.bgColor) ? options.bgColor : "#E0E5EB";
  const blur = /^[0-9]+px$/.test(options.glassBlur) ? options.glassBlur : "20px";
  const opacity = Math.max(0, Math.min(1, Number.parseFloat(options.glassOpacity) || 0.45));
  const sidebarW = /^[0-9]+$/.test(options.sidebarWidth) ? options.sidebarWidth : "230";
  const radiusMap: Record<string, string> = { small: "8", medium: "14", large: "20" };
  const radius = radiusMap[options.borderRadius] ?? "14";
  const heightMap: Record<string, string> = { compact: "70", standard: "90", loose: "110" };
  const topbarH = heightMap[options.topbarHeight] ?? "90";
  const accentHover = adjustBrightness(accent, -20);
  const glassBg = hexToRGBA("#ffffff", opacity);
  const glassBgStrong = hexToRGBA("#ffffff", Math.min(1, opacity + 0.17));

  const rules: string[] = [
    `:root{--accent:${accent};--accent-hover:${accentHover};--accent-soft:${hexToRGBA(accent, 0.1)};--accent-glow:${hexToRGBA(accent, 0.25)};--bg:${bg};--glass-blur:${blur};--glass-bg:${glassBg};--glass-bg-strong:${glassBgStrong};--sidebar-w:${sidebarW}px;--radius:${radius}px;--radius-sm:${Math.max(6, Number(radius) - 4)}px;--radius-xs:${Math.max(4, Number(radius) - 8)}px;--topbar-h:${topbarH}px}`,
  ];

  const orbColor = options.orbColor.trim();
  const orbSize = Number.parseInt(options.orbSize, 10) || 0;
  if (orbColor || orbSize) {
    const size = orbSize > 0 ? orbSize : 400;
    if (/^#[0-9a-fA-F]{6}$/.test(orbColor)) rules.push(`.orb-1,.orb-2,.orb-3{background:${orbColor}!important}`);
    if (orbSize > 0) rules.push(`.orb-1,.orb-2,.orb-3{width:${size}px!important;height:${size}px!important}`);
  }
  const bgSvg = options.bgSvgLight.trim();
  if (bgSvg) {
    if (/gradient|repeating/i.test(bgSvg)) rules.push(`html,body{background-image:${bgSvg}!important}`);
    else rules.push(`html,body{background-image:url("data:image/svg+xml,${encodeURIComponent(bgSvg)}")!important;background-repeat:repeat!important;background-size:auto!important}`);
  }
  if (options.customCSS) rules.push(options.customCSS);
  return `<style>${rules.join("\n")}</style>\n`;
}

/* ───────────────────────────── header.php ───────────────────────────── */

function renderHeader(
  data: ThemeBaseData,
  options: RobesOptions,
  title: string,
  pageKind: "index" | "inner",
  editUrl = "",
): string {
  const { urls, site } = data;
  const logoImg = options.logoImage;
  const blogName = options.blogName || site.title;
  const brand = logoImg
    ? `<img class="brand-logo-img" src="${escapeHtml(logoImg)}" alt="${escapeHtml(blogName)}">`
    : `<div class="brand-icon">${escapeHtml(firstChar(site.title))}</div>`;
  const mobileBrand = logoImg
    ? `<img class="m-brand-logo-img" src="${escapeHtml(logoImg)}" alt="">`
    : `<div class="m-brand-icon">${escapeHtml(firstChar(site.title))}</div>`;
  const favicon = options.faviconUrl
    ? `<link rel="icon" href="${escapeHtml(options.faviconUrl)}" type="image/png">\n`
    : "";
  const highlight = pageKind === "inner"
    ? '<link rel="stylesheet" href="https://cdn.bootcdn.net/ajax/libs/highlight.js/11.9.0/styles/github.min.css" media="print" onload="this.media=\'all\'">\n'
    : "";
  const ogImage = options.ogImage;
  const ogTags = [
    `<meta property="og:type" content="${pageKind === "inner" ? "article" : "website"}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(site.description || site.title)}">`,
    `<meta property="og:url" content="${escapeHtml(pageKind === "inner" ? urls.site : urls.site)}">`,
    ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : "",
    `<meta name="twitter:card" content="${pageKind === "inner" ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(site.description || site.title)}">`,
    ogImage ? `<meta name="twitter:image" content="${escapeHtml(ogImage)}">` : "",
  ].filter(Boolean).join("\n");
  const jsonLd = pageKind === "inner"
    ? { "@context": "https://schema.org", "@type": "Article", headline: title, author: { "@type": "Person", name: data.user?.screenName || site.title }, publisher: { "@type": "Organization", name: site.title }, ...(ogImage ? { image: ogImage } : {}) }
    : { "@context": "https://schema.org", "@type": "WebSite", name: site.title, url: urls.site, description: site.description || site.title };
  const accent = /^#[0-9a-fA-F]{6}$/.test(options.accentColor) ? options.accentColor : "#94c8d8";
  const editAttr = editUrl ? ` data-edit-url="${escapeHtml(editUrl)}"` : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(site.description)}">
<meta name="theme-color" content="${escapeHtml(accent)}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a1d27" media="(prefers-color-scheme: dark)">
${favicon}<link rel="alternate" type="application/rss+xml" title="${escapeHtml(site.title)} RSS" href="${escapeHtml(urls.feed)}">
${ogTags}
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<link rel="dns-prefetch" href="//cravatar.cn">
<link rel="dns-prefetch" href="//cdn.bootcdn.net">
<link rel="preconnect" href="https://cdn.bootcdn.net" crossorigin>
<link rel="preload" href="${THEME_ROOT}css/main.css" as="style">
<link rel="preload" href="${THEME_ROOT}js/main.v2.js" as="script">
<link rel="preload" href="${THEME_ROOT}fonts/zql-v3-subset.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="https://cdn.bootcdn.net/ajax/libs/font-awesome/6.5.1/css/all.min.css" media="print" onload="this.media='all'">
${highlight}<link rel="stylesheet" href="${THEME_ROOT}css/main.css">
${renderCssVars(options)}<meta name="generator" content="${escapeHtml(site.generator)}" />
</head>
<body data-page="${pageKind}"${editAttr}>

<div class="orb orb-1"></div>
<div class="orb orb-2"></div>
<div class="orb orb-3"></div>

<div class="page">
  <div class="shell glass">

    <header class="topbar">
      <button class="hamburger" id="hamburgerBtn"><i class="fa-solid fa-bars"></i></button>
      <div class="topbar-brand">
        ${brand}
        <span class="brand-name">${escapeHtml(blogName)}</span>
      </div>
      <div class="topbar-center">
        <i class="fa-solid fa-magnifying-glass"></i>
        <form action="${escapeHtml(urls.site)}" method="get" style="display:contents;">
          <input class="topbar-search" type="text" name="s" placeholder="搜索文章…">
        </form>
        ${mobileBrand}
        <span class="m-brand-name">${escapeHtml(blogName)}</span>
      </div>
      <div class="topbar-spacer"></div>
      <div class="topbar-actions">
        <a class="topbar-btn" id="editPostBtn" href="#" title="编辑文章" target="_blank" style="display:none"><i class="fa-regular fa-pen-to-square"></i></a>
        <button class="topbar-btn scroll-progress-btn" id="scrollTopBtn" title="回到顶部">
            <svg class="scroll-progress-ring" viewBox="0 0 34 34">
                <circle class="scroll-progress-bg" cx="17" cy="17" r="14" />
                <circle class="scroll-progress-bar" cx="17" cy="17" r="14" />
            </svg>
            <span class="scroll-progress-text" id="scrollPct">0</span>
        </button>
        <button class="topbar-btn" id="themeToggle" title="切换深色模式"><i class="fa-solid fa-moon"></i></button>
      </div>
    </header>
`;
}

/* ───────────────────────────── sidebar.php ───────────────────────────── */

function renderSidebar(data: ThemeBaseData, options: RobesOptions): string {
  const { urls, site } = data;
  const pages = data.pages
    .map((page) => {
      const active = data.post?.permalink === page.permalink;
      return `<a class="nav-item${active ? " active" : ""}" href="${escapeHtml(page.permalink)}">
                <i class="fa-solid ${navIcon(page.title)}"></i>${escapeHtml(page.title)}
            </a>`;
    })
    .join("\n            ");

  let categories = "";
  if (enabled(options, "showSidebarCategories")) {
    const items = data.categories
      .filter((category) => category.count > 0)
      .map((category) => {
        const active = data.archive?.type === "category" && data.archive.title === category.name;
        return `<a class="nav-item${active ? " active" : ""}" href="${escapeHtml(urls.category(category.slug))}">
                <i class="fa-solid fa-folder"></i>${escapeHtml(category.name)}
                <span class="nav-count">${category.count}</span>
            </a>`;
      })
      .join("\n            ");
    categories = `<div class="nav-divider"></div>
    <div class="nav-group">
        <div class="nav-group-title">
            <span>分类</span>
            <button class="section-toggle-btn" data-target="categoryList" title="收起/展开">
                <i class="fa-solid fa-chevron-up"></i>
            </button>
        </div>
        <div class="section-list" id="categoryList">
        ${items}
        </div>
    </div>`;
  }

  let tags = "";
  if (enabled(options, "showSidebarTags") && data.tags.length > 0) {
    const items = data.tags
      .filter((tag) => tag.count > 0)
      .map(
        (tag) =>
          `<a class="sidebar-tag" href="${escapeHtml(urls.tag(tag.slug))}" title="${tag.count} 篇文章">${escapeHtml(tag.name)}</a>`,
      )
      .join("\n            ");
    tags = `<div class="nav-divider"></div>
    <div class="nav-group">
        <div class="nav-group-title">
            <span>标签</span>
            <button class="section-toggle-btn" data-target="tagList" title="收起/展开">
                <i class="fa-solid fa-chevron-up"></i>
            </button>
        </div>
        <div class="section-list" id="tagList">
            <div class="sidebar-tags">
            ${items}
            </div>
        </div>
    </div>`;
  }

  const footerText = options.footerText || `© 2026 ${site.title}`;
  const icp = options.icpText
    ? `<div class="dot"></div>
        <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${escapeHtml(options.icpText)}</a>`
    : "";

  return `<aside class="sidebar">
    <div class="sidebar-mobile-header">
        <button class="sidebar-close" id="sidebarCloseBtn"><i class="fa-solid fa-xmark"></i></button>
    </div>

    <div class="nav-group">
        <a class="nav-item${data.archiveIsIndex ? " active" : ""}" href="${escapeHtml(urls.site)}">
            <i class="fa-solid fa-star"></i>首页
        </a>
        ${pages}
    </div>

    ${categories}
    ${tags}

    <div class="sidebar-footer">
        <span>${escapeHtml(footerText)}</span>
        ${icp}
        <div class="dot"></div>
        <span>Theme <a href="https://robes.xin/" target="_blank" rel="noopener noreferrer">Robes</a></span>
    </div>
</aside>`;
}

/* ───────────────────────────── footer.php ───────────────────────────── */

function renderFooter(data: ThemeBaseData, options: RobesOptions): string {
  const { site } = data;
  const footerText = options.footerText || `© 2026 ${site.title}`;
  const icp = options.icpText
    ? `<div class="dot"></div>
    <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${escapeHtml(options.icpText)}</a>`
    : "";
  const lightbox = enabled(options, "enableLightbox")
    ? `<div class="lightbox" id="lightbox">
    <button class="lightbox-close" id="lightboxClose"><i class="fa-solid fa-xmark"></i></button>
    <button class="lightbox-nav lightbox-prev" id="lightboxPrev"><i class="fa-solid fa-chevron-left"></i></button>
    <div class="lightbox-img-wrap">
        <img id="lightboxImg" src="" alt="">
    </div>
    <button class="lightbox-nav lightbox-next" id="lightboxNext"><i class="fa-solid fa-chevron-right"></i></button>
    <div class="lightbox-counter" id="lightboxCounter"></div>
</div>`
    : "";
  const robesConfig = {
    enableLightbox: enabled(options, "enableLightbox"),
    enablePJAX: enabled(options, "enablePJAX"),
    enableLinkCheck: enabled(options, "enableLinkCheck"),
    darkMode: options.darkMode,
    themeUrl: THEME_ROOT,
  };
  return `
  <div class="bottom-bar">
    <span>${escapeHtml(footerText)}</span>
    ${icp}
    <div class="dot"></div>
    <span>Theme <a href="https://robes.xin/" target="_blank" rel="noopener noreferrer">Robes</a></span>
  </div>
</div>
</div>

<div class="sidebar-overlay" id="sidebarOverlay"></div>

${lightbox}
<script>
var ROBES = ${JSON.stringify(robesConfig)};
</script>
<script src="${THEME_ROOT}js/main.v2.js" defer></script>
${options.customJS ? `<script>${options.customJS}</script>` : ""}
</body>
</html>`;
}

/** Shared page frame: header.php + sidebar.php, mirroring every Robes page template. */
function renderPageStart(
  data: ThemeBaseData,
  options: RobesOptions,
  title: string,
  pageKind: "index" | "inner",
  editUrl = "",
): string {
  return `${renderHeader(data, options, title, pageKind, editUrl)}
<div class="main-body">
    ${renderSidebar(data, options)}

    <div class="content-area">
        <div class="fade-top" id="fadeTop"></div>
        <div class="content-inner">
            <div class="content-scroll" id="feed">
`;
}

function renderPageEnd(data: ThemeBaseData, options: RobesOptions): string {
  return `            </div>
        </div>
        <div class="fade-bottom" id="fadeBottom"></div>
    </div>

${renderFooter(data, options)}`;
}

/* ───────────────────────────── pagination ───────────────────────────── */

function renderPagination(pagination: ThemePagination | null): string {
  if (!pagination || pagination.total <= 1) return "";
  const items: string[] = [];
  if (pagination.prev) items.push(`<li class="prev"><a href="${escapeHtml(pagination.prev)}">← 上一页</a></li>`);
  for (const item of pagination.items) {
    items.push(
      item.current
        ? `<li class="current"><a href="${escapeHtml(item.href)}">${item.page}</a></li>`
        : `<li><a href="${escapeHtml(item.href)}">${item.page}</a></li>`,
    );
  }
  if (pagination.next) items.push(`<li class="next"><a href="${escapeHtml(pagination.next)}">下一页 →</a></li>`);
  return `<ol class="page-navigator">${items.join("")}</ol>`;
}

/* ───────────────────────────── index.php ───────────────────────────── */

function stickyIds(options: RobesOptions): number[] {
  return options.stickyPostIds
    .split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .slice(0, 3);
}

function renderStickyCards(posts: ThemePostView[], ids: number[], options: RobesOptions, origin: string, now: number): string {
  if (ids.length === 0) return "";
  const order = new Map(ids.map((id, index) => [id, index]));
  const sticky = posts
    .filter((post) => order.has(post.cid))
    .sort((a, b) => (order.get(a.cid) ?? 999) - (order.get(b.cid) ?? 999));
  if (sticky.length === 0) return "";
  const cards = sticky
    .map((post) => {
      const cover = getPostImages(post.bodyHtml, 1, origin)[0] ?? "";
      const views = typeof post.views === "number" ? post.views : 0;
      const img = cover
        ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy">`
        : `<div class="sticky-img-fallback">${escapeHtml(firstChar(post.title))}</div>`;
      return `<a class="sticky-card" href="${escapeHtml(post.permalink)}">
            <div class="sticky-img">
                ${img}
                <span class="sticky-badge">置顶</span>
            </div>
            <div class="sticky-body">
                <div class="sticky-title">${escapeHtml(post.title)}</div>
                <div class="sticky-divider"></div>
                <div class="sticky-meta">
                    <span><i class="fa-regular fa-clock"></i> ${formatYmd(post.iso)}</span>
                    <span><i class="fa-regular fa-eye"></i> ${views}</span>
                    <span><i class="fa-regular fa-comment"></i> ${post.commentsNum}</span>
                </div>
            </div>
        </a>`;
    })
    .join("\n                        ");
  return `<div class="sticky-wrap sticky-count-${sticky.length}">
                        ${cards}
                    </div>`;
}

function renderPostCard(post: ThemePostView, options: RobesOptions, origin: string, now: number): string {
  const views = typeof post.views === "number" ? post.views : 0;
  if (options.cardStyle === "simple") {
    return `<a href="${escapeHtml(post.permalink)}" class="post-card-simple" data-views="${views}" data-comments="${post.commentsNum}">
            <div class="pcs-body">
                <h3 class="pcs-title">${escapeHtml(post.title)}</h3>
                <p class="pcs-excerpt">${escapeHtml(getExcerpt(post.bodyHtml, 120))}</p>
                <div class="pcs-meta">
                    <span class="pcs-meta-item"><i class="fa-regular fa-clock"></i> ${formatYmd(post.iso)}</span>
                    <span class="pcs-meta-item"><i class="fa-regular fa-eye"></i> ${views}</span>
                    <span class="pcs-meta-item"><i class="fa-regular fa-comment"></i> ${post.commentsNum}</span>
                </div>
            </div>
        </a>`;
  }

  const avatar = options.logoImage
    ? `<img class="post-avatar" src="${escapeHtml(options.logoImage)}" alt="">`
    : `<div class="post-avatar post-avatar-text">${escapeHtml(firstChar(options.blogName || "博"))}</div>`;
  const images = getPostImages(post.bodyHtml, Number.parseInt(options.showImageCount, 10) || 9, origin);
  const imageCount = Math.min(images.length, 9);
  const grid = images.length > 0
    ? `<div class="img-grid g${imageCount}">
                    ${images
                      .map(
                        (image, index) => `<div class="img-cell">
                            <img src="${escapeHtml(image)}" alt="" loading="lazy">
                            ${index === 8 && images.length > 9 ? `<div class="img-more">+${images.length - 9}</div>` : ""}
                        </div>`,
                      )
                      .join("\n                    ")}
                </div>`
    : "";
  return `<div class="post-card" data-views="${views}" data-comments="${post.commentsNum}">
            <div class="post-header">
                ${avatar}
                <div class="post-meta">
                    <div class="post-nickname"><a href="${escapeHtml(post.permalink)}">${escapeHtml(post.title)}</a></div>
                    <div class="post-time">${escapeHtml(humanTimeDiff(createdSeconds(post.iso), now))} · ${escapeHtml(post.authorName)}</div>
                </div>
            </div>

            <a href="${escapeHtml(post.permalink)}" class="post-content-link">
                <div class="post-content">
                    ${escapeHtml(getExcerpt(post.bodyHtml, 200))}
                </div>
            </a>

            ${grid}

            <div class="post-actions">
                <button class="action-btn" onclick="location.href='${escapeHtml(post.permalink)}#comments'">
                    <i class="fa-regular fa-comment"></i>
                    <span>${post.commentsNum}</span>
                </button>
                <button class="action-btn" onclick="sharePost('${escapeHtml(post.permalink)}', '${escapeHtml(post.title)}')">
                    <i class="fa-solid fa-share-nodes"></i>
                    <span>分享</span>
                </button>
            </div>
        </div>`;
}

export function renderRobesArchive(data: ThemeArchiveData): string {
  const options = readOptions(data);
  const { urls, site } = data;
  const now = Math.floor(Date.now() / 1000);
  const isIndex = data.archive.type === "index" || data.archive.type === "front";
  const archiveTitle = isIndex ? site.title : data.archive.title;
  const title = isIndex ? site.title : `${archiveTitle} - ${site.title}`;
  const searchValue = data.archive.type === "search" ? data.archive.title : "";
  const searchHint = data.archive.type === "search"
    ? `<div class="search-result-hint">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <span>搜索 <strong>${escapeHtml(data.archive.title)}</strong> 的结果，共 ${data.posts.length} 篇文章</span>
                </div>`
    : "";
  const hitokoto = isIndex && enabled(options, "enableHitokoto")
    ? `<div class="hitokoto-banner" id="hitokoto">
                    <i class="fa-solid fa-quote-left" style="color:var(--accent);margin-right:10px;font-size:14px;position:relative;z-index:2;"></i>
                    <span class="hitokoto-text" id="hitokotoText">加载中…</span>
                </div>`
    : "";
  const sortTabs = enabled(options, "enableSortTabs")
    ? `<div class="content-tabs" id="sortTabs">
                    <span class="content-tab active" data-sort="default">最新发布</span>
                    <span class="content-tab" data-sort="views">热度排序</span>
                    <span class="content-tab" data-sort="comments">评论排序</span>
                </div>`
    : "";
  const sticky = isIndex ? renderStickyCards(data.posts, stickyIds(options), options, urls.origin, now) : "";
  const stickySet = new Set(stickyIds(options));
  const posts = data.posts
    .filter((post) => !stickySet.has(post.cid))
    .map((post) => renderPostCard(post, options, urls.origin, now))
    .join("\n                ");
  const body = posts || `<div class="post-card" style="text-align:center;color:var(--text-secondary);padding:40px;">
                        <i class="fa-solid fa-inbox" style="font-size:32px;margin-bottom:12px;display:block;color:var(--text-light);"></i>
                        还没有发表文章
                    </div>`;
  const pagination = data.posts.length > 0
    ? `<div class="pagination">${renderPagination(data.pagination)}</div>`
    : "";

  return `${renderPageStart(data, options, title, "index")}
                <form class="mobile-search" action="${escapeHtml(urls.site)}" method="get">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="text" name="s" placeholder="搜索文章…" autocomplete="off" value="${escapeHtml(searchValue)}">
                </form>

                ${searchHint}
                ${hitokoto}
                ${sortTabs}
                ${sticky}
                ${body}
                ${pagination}
${renderPageEnd(data, options)}`;
}

/* ───────────────────────────── comments.php ───────────────────────────── */

function renderComment(comment: ThemeCommentView, data: ThemeSingleData, now: number): string {
  const author = comment.authorUrl
    ? `<a href="${escapeHtml(comment.authorUrl)}" target="_blank" rel="external nofollow">${escapeHtml(comment.author)}</a>`
    : escapeHtml(comment.author);
  const hash = "0".repeat(32);
  const childClass = comment.levels > 0 ? " cmt-is-child" : "";
  const children = comment.children.length > 0
    ? `<div class="cmt-children">${comment.children.map((child) => renderComment(child, data, now)).join("")}</div>`
    : "";
  return `<li id="li-${escapeHtml(comment.theId)}" class="cmt-item${childClass}">
    <div class="cmt-card" id="${escapeHtml(comment.theId)}">
        <div class="cmt-avatar-col">
            <img class="cmt-avatar" src="https://cravatar.cn/avatar/${hash}?s=80&d=mp" alt="" loading="lazy">
        </div>
        <div class="cmt-body">
            <div class="cmt-header">
                <div class="cmt-user">
                    <span class="cmt-name">${author}</span>
                </div>
                <time class="cmt-time">${escapeHtml(humanTimeDiff(createdSeconds(comment.iso), now))}</time>
            </div>
            <div class="cmt-text">${comment.textHtml}</div>
            <div class="cmt-actions">
                <a href="javascript:;" class="cmt-reply-btn" data-cid="${escapeHtml(comment.theId)}" data-coid="${comment.coid}"><i class="fa-regular fa-comment"></i> 回复</a>
            </div>
        </div>
    </div>
    ${children}
</li>`;
}

function renderComments(data: ThemeSingleData): string {
  const form = data.commentForm;
  const now = Math.floor(Date.now() / 1000);
  const count = data.commentTotal;
  const label = count === 0 ? "暂无评论" : count === 1 ? "1条评论" : `${count}条评论`;
  const formArea = form.allowComment
    ? `<div class="cmt-form-area" id="${escapeHtml(form.respondId)}">
        <div class="cmt-reply-bar" id="cmt-reply-bar" style="display:none;">
            <i class="fa-solid fa-reply"></i>
            <span id="cmt-reply-info"></span>
            <button type="button" class="cmt-cancel-btn" id="cmt-cancel-btn"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="cmt-form" id="cmt-form-wrap">
            <form method="post" action="${escapeHtml(form.action)}" id="comment-form">
                <input type="hidden" name="_" value="${escapeHtml(form.token)}" />
                <input type="hidden" name="parent" id="comment-parent" value="" />
                ${form.user
                  ? `<div class="cmt-logged">已登录为 <strong>${escapeHtml(form.user.screenName)}</strong> <a href="${escapeHtml(form.user.logoutUrl)}" class="no-pjax">退出</a></div>`
                  : `<div class="cmt-fields">
                    <input type="text" name="author" placeholder="昵称 *" value="${escapeHtml(form.remember.author)}" required maxlength="50" />
                    <input type="email" name="mail" placeholder="邮箱 *" value="${escapeHtml(form.remember.mail)}" required maxlength="100" />
                    <input type="url" name="url" placeholder="网址" value="${escapeHtml(form.remember.url)}" maxlength="100" />
                </div>`}
                <div class="cmt-textarea-wrap">
                    <textarea name="text" rows="3" placeholder="说点什么吧…" required>${escapeHtml(form.remember.text)}</textarea>
                </div>
                <div class="cmt-form-bar">
                    <div class="cmt-form-left">
                        <button type="button" class="cmt-emoji-btn" id="cmt-emoji-btn"><i class="fa-regular fa-face-smile"></i></button>
                        <span class="cmt-hint">Ctrl + Enter 发送</span>
                    </div>
                    <button type="submit" class="cmt-submit" id="comment-submit">提交评论</button>
                </div>
            </form>
        </div>
        <div class="cmt-emoji-panel" id="cmt-emoji-panel" style="display:none;"></div>
    </div>`
    : `<p class="cmt-closed"><i class="fa-solid fa-lock"></i> 评论已关闭</p>`;
  const list = data.comments.length > 0
    ? `<ol class="cmt-list">${data.comments.map((comment) => renderComment(comment, data, now)).join("")}</ol>`
    : `<div class="cmt-empty"><i class="fa-regular fa-message"></i><p>还没有评论，来说点什么吧</p></div>`;

  return `<div class="cmt-section" id="comments">
    <div class="cmt-section-head">
        <h3 class="cmt-title"><i class="fa-regular fa-comments"></i> ${escapeHtml(label)}</h3>
    </div>

    ${formArea}
    ${list}
</div>`;
}

/* ───────────────────────────── post.php / page.php ───────────────────────────── */

function renderArticle(data: ThemeSingleData, options: RobesOptions): string {
  const post = data.post;
  const isPost = data.kind === "post";
  const wordCount = getWordCount(post.bodyHtml);
  const readTime = Math.max(1, Math.ceil(wordCount / 500));
  const views = typeof post.views === "number" ? post.views : 0;
  const likes = typeof post.likes === "number" ? post.likes : 0;
  const liked = data.likedCids?.has(post.cid) ?? false;
  const titleBlock = enabled(options, "enableTOC")
    ? `<div class="article-title-row">
                        <h1 class="article-title">${escapeHtml(post.title)}</h1>
                        <button class="toc-inline-btn" id="tocInlineBtn" title="展开目录" style="display:none;">
                            <i class="fa-solid fa-list"></i>
                        </button>
                    </div>
                    <div class="toc-wrap" id="articleTOC"></div>`
    : `<h1 class="article-title">${escapeHtml(post.title)}</h1>`;
  const meta = `<div class="article-meta">
                        <span class="article-meta-item">
                            <i class="fa-regular fa-calendar"></i>
                            ${formatCnDate(post.iso)}
                        </span>
                        <span class="article-meta-item">
                            <i class="fa-regular fa-eye"></i>
                            ${views} 阅读
                        </span>
                        <span class="article-meta-item">
                            <i class="fa-regular fa-comment"></i>
                            ${post.commentsNum} 评论
                        </span>
                        ${isPost ? `<span class="article-meta-item">
                            <i class="fa-regular fa-clock"></i>
                            约 ${readTime} 分钟
                        </span>` : ""}
                        <span class="article-meta-item">
                            <i class="fa-regular fa-file-word"></i>
                            ${wordCount} 字
                        </span>
                    </div>`;
  const authorBar = options.postAvatar
    ? `<div class="article-author-bar">
                        <img class="article-author-avatar" src="${escapeHtml(options.postAvatar)}" alt="">
                        <span class="article-author-name">${escapeHtml(options.blogName || data.site.title)}</span>
                    </div>`
    : "";
  const likeWrap = `<div class="like-wrap">
                        <button class="like-btn${liked ? " liked" : ""}" id="likeBtn" data-cid="${post.cid}" data-liked="${liked ? "1" : "0"}">
                            <i class="${liked ? "fa-solid" : "fa-regular"} fa-heart"></i>
                            <span class="like-text">${liked ? "已喜欢" : isPost ? "喜欢这篇文章" : "喜欢这个页面"}</span>
                            <span class="like-count">${likes}</span>
                        </button>
                    </div>`;
  const tags = isPost && data.tagsHtml
    ? `<div class="article-tags" id="articleTags">${data.tagsHtml}</div>`
    : `<div class="article-tags" id="articleTags"></div>`;
  const nav = isPost && enabled(options, "enablePostNav")
    ? `<div class="post-nav">
                        ${data.prev
                          ? `<a class="post-nav-item post-nav-prev" href="${escapeHtml(data.prev.permalink)}">
                            <span class="post-nav-label"><i class="fa-solid fa-chevron-left"></i> 上一篇</span>
                            <span class="post-nav-title">${escapeHtml(data.prev.title)}</span>
                        </a>`
                          : `<div class="post-nav-item post-nav-prev post-nav-empty">
                            <span class="post-nav-label"><i class="fa-solid fa-chevron-left"></i> 上一篇</span>
                            <span class="post-nav-title">已经是第一篇了</span>
                        </div>`}
                        ${data.next
                          ? `<a class="post-nav-item post-nav-next" href="${escapeHtml(data.next.permalink)}">
                            <span class="post-nav-label">下一篇 <i class="fa-solid fa-chevron-right"></i></span>
                            <span class="post-nav-title">${escapeHtml(data.next.title)}</span>
                        </a>`
                          : `<div class="post-nav-item post-nav-next post-nav-empty">
                            <span class="post-nav-label">下一篇 <i class="fa-solid fa-chevron-right"></i></span>
                            <span class="post-nav-title">已经是最后一篇了</span>
                        </div>`}
                    </div>`
    : "";
  const pageClass = isPost ? "article" : "article standalone-page";

  return `<article class="${pageClass}">
                    ${titleBlock}
                    ${meta}
                    ${authorBar}
                    <div class="article-content" id="articleContent">
                        ${post.bodyHtml}
                    </div>
                    ${likeWrap}
                    ${tags}
                    ${nav}
                </article>`;
}

export function renderRobesSingle(data: ThemeSingleData): string {
  const options = readOptions(data);
  const { urls } = data;
  if (data.isNotFound) return renderRobesNotFound(data);
  const title = `${data.post.title} - ${data.site.title}`;
  const editUrl = data.user && data.kind !== "attachment"
    ? `${urls.admin}write-${data.kind === "post" ? "post" : "page"}.php?cid=${data.post.cid}`
    : "";
  const article = data.kind === "attachment"
    ? `<article class="article standalone-page">
                    <h1 class="article-title">${escapeHtml(data.post.title)}</h1>
                    <div class="article-content" id="articleContent">
                        ${data.attachmentUrl
                          ? data.attachmentIsImage
                            ? `<img src="${escapeHtml(data.attachmentUrl)}" alt="${escapeHtml(data.post.title)}">`
                            : `<a href="${escapeHtml(data.attachmentUrl)}">下载附件</a>`
                          : postBody(data.post)}
                    </div>
                </article>`
    : renderArticle(data, options);

  return `${renderPageStart(data, options, title, "inner", editUrl)}
                ${article}

                <div id="comments">
                    ${renderComments(data)}
                </div>
${renderPageEnd(data, options)}`;
}

function postBody(post: ThemePostView): string {
  return post.bodyHtml;
}

/* ───────────────────────────── 404.php ───────────────────────────── */

export function renderRobesNotFound(data: ThemeBaseData): string {
  const options = readOptions(data);
  const now = Math.floor(Date.now() / 1000);
  const title = `页面没找到 - ${data.site.title}`;
  const recommend = data.recentPosts.length > 0
    ? `<div class="error-recommend">
                        <h3 class="error-recommend-title"><i class="fa-solid fa-shuffle"></i> 随便看看</h3>
                        <div class="error-recommend-grid">
                            ${data.recentPosts
                              .slice(0, 4)
                              .map(
                                (post) => `<a class="error-recommend-card" href="${escapeHtml(post.permalink)}">
                                <div class="error-recommend-cover error-recommend-fallback"><span>${escapeHtml(firstChar(post.title))}</span></div>
                                <div class="error-recommend-info">
                                    <span class="error-recommend-card-title">${escapeHtml(post.title)}</span>
                                </div>
                            </a>`,
                              )
                              .join("\n                            ")}
                        </div>
                    </div>`
    : "";
  return `${renderPageStart(data, options, title, "inner")}
                <div class="error-page">
                    <div class="error-code">404</div>
                    <h2 class="error-title">页面走丢了</h2>
                    <p class="error-desc">你访问的页面不存在或已被删除，可能是链接有误或页面已被移除</p>
                    <form class="error-search" action="${escapeHtml(data.urls.site)}" method="get">
                        <i class="fa-solid fa-magnifying-glass"></i>
                        <input type="text" name="s" placeholder="搜索文章…" autocomplete="off">
                    </form>
                    <div class="error-actions">
                        <a href="${escapeHtml(data.urls.site)}" class="error-btn"><i class="fa-solid fa-home"></i> 返回首页</a>
                        <a href="javascript:history.back()" class="error-btn error-btn-outline"><i class="fa-solid fa-arrow-left"></i> 返回上页</a>
                    </div>
                    ${recommend}
                </div>
${renderPageEnd(data, options)}`;
}
