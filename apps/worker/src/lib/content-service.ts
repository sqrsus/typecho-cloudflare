import { createRandomToken, hmacSha256 } from "@typecho-cloudflare/core";
import type { ContentRecord } from "../db/contents";
import type { SiteContext } from "../site-context";
import {
  renderContent,
  stripMarkdownMarker,
} from "./markdown";
import { slugifyName } from "../db/metas";

export interface SaveContentInput {
  type: "post" | "page";
  cid?: number;
  authorId: number;
  title: string;
  slug: string;
  text: string;
  markdown: boolean;
  publish: boolean;
  visibility: string;
  password: string;
  date: string;
  order: number;
  template: string;
  parent: number;
  allowComment: boolean;
  allowPing: boolean;
  allowFeed: boolean;
  categories: number[];
  tags: string;
  fields: Record<string, string[]>;
}

export interface SaveContentResult {
  cid: number;
  slug: string;
  created: number;
  status: string;
}

const VALID_STATUSES = new Set(["publish", "hidden", "private", "waiting", "draft"]);

function parseLocalDate(raw: string, timezoneOffsetSeconds: number, fallback: number): number {
  const value = raw.trim();
  if (!value) return fallback;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!match) return fallback;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] ?? "0");
  const minute = Number(match[5] ?? "0");
  const second = Number(match[6] ?? "0");
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return fallback;
  }
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(utc)) return fallback;
  return Math.floor(utc / 1000) - timezoneOffsetSeconds;
}

function normalizeStatus(input: SaveContentInput): { status: string; password: string | null } {
  if (!input.publish) {
    return { status: "draft", password: input.visibility === "password" ? input.password : null };
  }
  if (input.visibility === "password") {
    const password = input.password.trim();
    return password.length > 0
      ? { status: "publish", password }
      : { status: "publish", password: null };
  }
  const status = VALID_STATUSES.has(input.visibility) ? input.visibility : "publish";
  return { status: status === "draft" ? "publish" : status, password: null };
}

function uniqueSlug(site: SiteContext, requested: string, title: string, cid: number, type: "post" | "page"): string {
  const base =
    slugifyName(requested) ||
    slugifyName(stripMarkdownMarker(title)) ||
    (type === "post" ? "post" : "page");
  let candidate = base.slice(0, 120) || "entry";
  let suffix = 1;
  while (site.contents.slugExists(candidate, cid)) {
    suffix += 1;
    candidate = `${base.slice(0, 110)}-${suffix}`;
  }
  return candidate;
}

export function findContentForEdit(site: SiteContext, cid: number): ContentRecord | undefined {
  return site.contents.findById(cid);
}

export async function saveContent(site: SiteContext, input: SaveContentInput): Promise<SaveContentResult> {
  const now = Math.floor(Date.now() / 1000);
  const existing = input.cid ? site.contents.findById(input.cid) : undefined;
  if (existing && existing.type !== input.type) {
    throw new Error("Content type mismatch");
  }

  const title = input.title.trim() || "未命名文档";
  const sourceText = stripMarkdownMarker(input.text);
  const markdown = input.markdown && site.options.getBoolean("markdown", true);
  const rawBefore = await site.hooks.applyFilters("content.render.before", sourceText);
  const rendered = renderContent(rawBefore, markdown);
  const filteredAfter = await site.hooks.applyFilters("content.render.after", rendered.rendered);
  const { status, password } = normalizeStatus(input);
  const created = parseLocalDate(
    input.date,
    site.options.getNumber("timezone", 28800),
    existing?.created ?? now,
  );
  const requestedSlug = input.slug.trim();
  const slug = uniqueSlug(site, requestedSlug, title, input.cid ?? 0, input.type);
  const template = input.template.trim() || null;
  const order = Number.isFinite(input.order) ? input.order : 0;
  const parent = Number.isFinite(input.parent) && input.parent > 0 ? input.parent : 0;

  const categoryMids =
    input.type === "post"
      ? (input.categories.length > 0
          ? input.categories
          : [site.options.getNumber("defaultCategory", 1)]
        ).filter((mid) => Number.isInteger(mid) && mid > 0)
      : [];
  const tags = input.type === "post" ? site.metas.ensureTags(input.tags) : [];

  let cid: number;
  if (existing) {
    cid = existing.cid;
    site.contents.update(cid, {
      title,
      slug,
      modified: now,
      text: rendered.text,
      rendered: filteredAfter,
      excerpt: rendered.excerpt,
      order,
      template,
      status,
      password,
      allowComment: input.allowComment ? "1" : "0",
      allowPing: input.allowPing ? "1" : "0",
      allowFeed: input.allowFeed ? "1" : "0",
      parent,
      created,
    });
  } else {
    cid = site.contents.insert({
      title,
      slug,
      created,
      modified: now,
      text: rendered.text,
      rendered: filteredAfter,
      excerpt: rendered.excerpt,
      order,
      authorId: input.authorId,
      template,
      type: input.type,
      status,
      password,
      commentsNum: 0,
      allowComment: input.allowComment ? "1" : "0",
      allowPing: input.allowPing ? "1" : "0",
      allowFeed: input.allowFeed ? "1" : "0",
      parent,
    });
  }

  if (input.type === "post") {
    const mids = [...categoryMids, ...tags.map((tag) => tag.mid)];
    site.metas.setRelationships(cid, mids);
    for (const mid of mids) site.metas.refreshCount(mid);
  }

  const fieldValues: Record<string, unknown> = {};
  for (const [key, values] of Object.entries(input.fields)) {
    const value = values[values.length - 1] ?? "";
    if (value.trim().length === 0) continue;
    fieldValues[key] = value;
  }
  site.fields.replaceAll(cid, fieldValues);

  const secret = site.options.getString("secret", "");
  let storedSlug = slug;
  if (secret && !requestedSlug && !existing) {
    const token = (await hmacSha256(secret, `${slug}\n${title}`)).slice(0, 12);
    storedSlug = `${slug}-${token.toLowerCase()}`;
    site.contents.updateSlug(cid, storedSlug);
  }

  await site.hooks.doAction("content.saved", {
    cid,
    title,
    slug,
    text: rendered.text,
    type: input.type,
    status,
    authorId: input.authorId,
  });

  return { cid, slug: storedSlug, created, status };
}

export function createUploadSlug(name: string): string {
  return `${slugifyName(name) || "file"}-${createRandomToken(6).toLowerCase()}`;
}
