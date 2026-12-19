import type { Database } from "./database";
import { chunk } from "./database";

export interface ContentRecord {
  cid: number;
  title: string;
  slug: string;
  created: number;
  modified: number;
  text: string;
  rendered: string;
  excerpt: string;
  order: number;
  authorId: number;
  template: string | null;
  type: "post" | "page" | "attachment" | string;
  status: string;
  password: string | null;
  commentsNum: number;
  allowComment: string;
  allowPing: string;
  allowFeed: string;
  parent: number;
}

export interface NewContentInput {
  title: string;
  slug: string;
  created: number;
  modified: number;
  text: string;
  rendered: string;
  excerpt: string;
  order?: number;
  authorId: number;
  template?: string | null;
  type: "post" | "page" | "attachment";
  status: string;
  password?: string | null;
  commentsNum?: number;
  allowComment?: "0" | "1";
  allowPing?: "0" | "1";
  allowFeed?: "0" | "1";
  parent?: number;
}

export interface UpdateContentInput {
  title: string;
  slug: string;
  modified: number;
  text: string;
  rendered: string;
  excerpt: string;
  order: number;
  template: string | null;
  status: string;
  password: string | null;
  allowComment: "0" | "1";
  allowPing: "0" | "1";
  allowFeed: "0" | "1";
  parent: number;
  created?: number;
}

export interface CategoryRecord {
  mid: number;
  name: string;
  slug: string;
  description: string;
  count: number;
  order?: number;
  parent?: number;
}

export interface MetaRecord {
  mid: number;
  name: string;
  slug: string;
  type: string;
  description: string;
  count: number;
  order: number;
  parent: number;
}

export interface MonthlyArchiveRecord {
  year: number;
  month: number;
  count: number;
}

export interface ContentCategoryRecord {
  cid: number;
  name: string;
  slug: string;
}

export interface RecentCommentRecord {
  coid: number;
  cid: number;
  author: string;
  text: string;
  created: number;
  postTitle: string;
  postSlug: string;
  postType: string;
}

export interface AdminContentFilter {
  status?: string;
  keywords?: string;
  categoryMid?: number;
  uid?: number;
  page: number;
  pageSize: number;
}

export interface AttachmentData {
  name: string;
  path: string;
  key: string;
  size: number;
  type: string;
  mime: string;
}

export interface AttachmentRecord extends ContentRecord {
  attachment: AttachmentData;
}

const CONTENT_COLUMNS = `cid, title, slug, created, modified, text, rendered, excerpt, "order" AS "order", authorId, template, type, status, password, commentsNum, allowComment, allowPing, allowFeed, parent`;

export function parseAttachmentData(row: ContentRecord): AttachmentData {
  try {
    const parsed = JSON.parse(row.text) as Partial<AttachmentData>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : row.title,
      path: typeof parsed.path === "string" ? parsed.path : "",
      key: typeof parsed.key === "string" ? parsed.key : "",
      size: typeof parsed.size === "number" ? parsed.size : 0,
      type: typeof parsed.type === "string" ? parsed.type : "",
      mime: typeof parsed.mime === "string" ? parsed.mime : "application/octet-stream",
    };
  } catch {
    return { name: row.title, path: "", key: "", size: 0, type: "", mime: "application/octet-stream" };
  }
}

export function isImageAttachment(attachment: Pick<AttachmentData, "type" | "mime">): boolean {
  const type = attachment.type.toLowerCase();
  if (type === "svg" || attachment.mime.toLowerCase().includes("svg")) return false;
  return (
    ["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "tiff", "ico"].includes(type) ||
    /^image\/(jpeg|png|gif|webp|bmp|avif|tiff|x-icon)$/i.test(attachment.mime)
  );
}

function defaultNow(): number {
  return Math.floor(Date.now() / 1000);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export class ContentsRepository {
  constructor(private readonly db: Database) {}

  findById(cid: number): ContentRecord | undefined {
    return this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents WHERE cid = ? LIMIT 1`,
      cid,
    );
  }

  /** Publicly reachable post/page: published or unlisted (hidden). */
  findViewableById(
    cid: number,
    options: { includePrivate?: boolean; now?: number } = {},
  ): ContentRecord | undefined {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    return this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE cid = ? AND type IN ('post', 'page')
         AND (status IN ('publish', 'hidden') OR (status = 'private' AND ? = 1))
         AND created <= ?
       LIMIT 1`,
      cid,
      options.includePrivate ? 1 : 0,
      now,
    );
  }

  findPageBySlug(slug: string, options: { now?: number } = {}): ContentRecord | undefined {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    return this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE slug = ? AND type = 'page' AND status IN ('publish', 'hidden') AND created <= ? LIMIT 1`,
      slug,
      now,
    );
  }

  findPostBySlug(slug: string, options: { now?: number } = {}): ContentRecord | undefined {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    return this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE slug = ? AND type = 'post' AND status IN ('publish', 'hidden') AND created <= ? LIMIT 1`,
      slug,
      now,
    );
  }

  findAttachment(cid: number): AttachmentRecord | undefined {
    const row = this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents WHERE cid = ? AND type = 'attachment' LIMIT 1`,
      cid,
    );
    return row ? { ...row, attachment: parseAttachmentData(row) } : undefined;
  }

  listPublishedPosts(limit: number, offset = 0, now = defaultNow()): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE type = 'post' AND status = 'publish' AND created <= ?
       ORDER BY created DESC, cid DESC LIMIT ? OFFSET ?`,
      now,
      limit,
      offset,
    );
  }

  countPublishedPosts(now = defaultNow()): number {
    const row = this.db.one<{ count: number }>(
      "SELECT COUNT(*) AS count FROM typecho_contents WHERE type = 'post' AND status = 'publish' AND created <= ?",
      now,
    );
    return row?.count ?? 0;
  }

  listPublishedPages(now = defaultNow()): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE type = 'page' AND status = 'publish' AND created <= ?
       ORDER BY "order" ASC, created DESC, cid DESC`,
      now,
    );
  }

  listRecentPosts(
    limit: number,
    now = defaultNow(),
  ): Array<Pick<ContentRecord, "cid" | "title" | "slug" | "created">> {
    return this.db.all(
      `SELECT cid, title, slug, created FROM typecho_contents
       WHERE type = 'post' AND status = 'publish' AND created <= ?
       ORDER BY created DESC, cid DESC LIMIT ?`,
      now,
      limit,
    );
  }

  /** Random published posts (used by themed 404 recommendations). */
  listRandomPosts(limit: number, now = defaultNow()): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE type = 'post' AND status = 'publish' AND created <= ?
       ORDER BY RANDOM() LIMIT ?`,
      now,
      limit,
    );
  }

  listCategories(): CategoryRecord[] {
    return this.db.all<CategoryRecord>(
      `SELECT m.mid, m.name, m.slug, m.description,
              (SELECT COUNT(*) FROM typecho_relationships r
                 JOIN typecho_contents c ON c.cid = r.cid
                WHERE r.mid = m.mid AND c.type = 'post' AND c.status = 'publish') AS count
       FROM typecho_metas m WHERE m.type = 'category'
       ORDER BY m."order" ASC, m.mid ASC`,
    );
  }

  listCategoriesForContents(cids: readonly number[]): Map<number, Array<{ name: string; slug: string }>> {
    const result = new Map<number, Array<{ name: string; slug: string }>>();
    for (const group of chunk(cids, 80)) {
      const placeholders = group.map(() => "?").join(", ");
      const rows = this.db.all<ContentCategoryRecord>(
        `SELECT r.cid, m.name, m.slug
         FROM typecho_relationships r
         JOIN typecho_metas m ON m.mid = r.mid
         WHERE r.cid IN (${placeholders}) AND m.type = 'category'
         ORDER BY m."order" ASC, m.mid ASC`,
        ...group,
      );
      for (const row of rows) {
        const existing = result.get(row.cid) ?? [];
        existing.push({ name: row.name, slug: row.slug });
        result.set(row.cid, existing);
      }
    }
    return result;
  }

  listMonthlyArchives(timezoneOffsetSeconds: number): MonthlyArchiveRecord[] {
    return this.db.all<MonthlyArchiveRecord>(
      `SELECT CAST(strftime('%Y', created + ?, 'unixepoch') AS INTEGER) AS year,
              CAST(strftime('%m', created + ?, 'unixepoch') AS INTEGER) AS month,
              COUNT(*) AS count
       FROM typecho_contents
       WHERE type = 'post' AND status = 'publish'
       GROUP BY year, month
       ORDER BY year DESC, month DESC`,
      timezoneOffsetSeconds,
      timezoneOffsetSeconds,
    );
  }

  listRecentComments(limit: number): RecentCommentRecord[] {
    return this.db.all<RecentCommentRecord>(
      `SELECT c.coid, c.cid, c.author, c.text, c.created,
              p.title AS postTitle, p.slug AS postSlug, p.type AS postType
       FROM typecho_comments c
       JOIN typecho_contents p ON p.cid = c.cid
       WHERE c.status = 'approved' AND p.status = 'publish'
       ORDER BY c.created DESC, c.coid DESC LIMIT ?`,
      limit,
    );
  }

  insert(input: NewContentInput): number {
    this.db.run(
      `INSERT INTO typecho_contents
        (title, slug, created, modified, text, rendered, excerpt, "order", authorId,
         template, type, status, password, commentsNum, allowComment, allowPing, allowFeed, parent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.title,
      input.slug,
      input.created,
      input.modified,
      input.text,
      input.rendered,
      input.excerpt,
      input.order ?? 0,
      input.authorId,
      input.template ?? null,
      input.type,
      input.status,
      input.password ?? null,
      input.commentsNum ?? 0,
      input.allowComment ?? "1",
      input.allowPing ?? "1",
      input.allowFeed ?? "1",
      input.parent ?? 0,
    );
    const row = this.db.one<{ cid: number }>("SELECT last_insert_rowid() AS cid");
    if (!row) {
      throw new Error("Failed to read inserted content cid");
    }
    return row.cid;
  }

  update(cid: number, input: UpdateContentInput): void {
    this.db.run(
      `UPDATE typecho_contents
          SET title = ?, slug = ?, modified = ?, text = ?, rendered = ?, excerpt = ?,
              "order" = ?, template = ?, status = ?, password = ?,
              allowComment = ?, allowPing = ?, allowFeed = ?, parent = ?
        WHERE cid = ?`,
      input.title,
      input.slug,
      input.modified,
      input.text,
      input.rendered,
      input.excerpt,
      input.order,
      input.template,
      input.status,
      input.password,
      input.allowComment,
      input.allowPing,
      input.allowFeed,
      input.parent,
      cid,
    );
    if (typeof input.created === "number") {
      this.db.run("UPDATE typecho_contents SET created = ? WHERE cid = ?", input.created, cid);
    }
  }

  updateTitle(cid: number, title: string): void {
    this.db.run(
      "UPDATE typecho_contents SET title = ?, modified = ? WHERE cid = ?",
      title,
      Math.floor(Date.now() / 1000),
      cid,
    );
  }

  updateSlug(cid: number, slug: string): void {
    this.db.run("UPDATE typecho_contents SET slug = ? WHERE cid = ?", slug, cid);
  }

  updateCommentsNum(cid: number): void {
    this.db.run(
      `UPDATE typecho_contents
          SET commentsNum = (SELECT COUNT(*) FROM typecho_comments
                              WHERE cid = ? AND status = 'approved')
        WHERE cid = ?`,
      cid,
      cid,
    );
  }

  delete(cid: number): void {
    this.db.run("DELETE FROM typecho_relationships WHERE cid = ?", cid);
    this.db.run("DELETE FROM typecho_fields WHERE cid = ?", cid);
    this.db.run("DELETE FROM typecho_comments WHERE cid = ?", cid);
    this.db.run("UPDATE typecho_contents SET parent = 0 WHERE parent = ?", cid);
    this.db.run("DELETE FROM typecho_contents WHERE cid = ?", cid);
  }

  slugExists(slug: string, ignoreCid = 0): boolean {
    const row = this.db.one<{ cid: number }>(
      "SELECT cid FROM typecho_contents WHERE slug = ? AND cid <> ? LIMIT 1",
      slug,
      ignoreCid,
    );
    return Boolean(row);
  }

  listAdmin(type: "post" | "page", filter: AdminContentFilter): { rows: ContentRecord[]; total: number } {
    const where: string[] = ["c.type = ?"];
    const bindings: SqlStorageValue[] = [type];

    if (filter.status === "waiting" || filter.status === "draft") {
      where.push("c.status = ?");
      bindings.push(filter.status);
    } else if (filter.status === "publish" || filter.status === "hidden" || filter.status === "private") {
      where.push("c.status = ?");
      bindings.push(filter.status);
    }

    const keyword = (filter.keywords ?? "").trim();
    if (keyword.length > 0) {
      where.push("(c.title LIKE ? ESCAPE '\\' OR c.text LIKE ? ESCAPE '\\')");
      const like = `%${escapeLike(keyword)}%`;
      bindings.push(like, like);
    }
    if (typeof filter.uid === "number" && filter.uid > 0) {
      where.push("c.authorId = ?");
      bindings.push(filter.uid);
    }
    if (typeof filter.categoryMid === "number" && filter.categoryMid > 0) {
      where.push(
        `EXISTS (SELECT 1 FROM typecho_relationships r WHERE r.cid = c.cid AND r.mid = ?)`,
      );
      bindings.push(filter.categoryMid);
    }

    const whereSql = where.join(" AND ");
    const countRow = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_contents c WHERE ${whereSql}`,
      ...bindings,
    );
    const total = countRow?.count ?? 0;
    const pageSize = Math.max(1, filter.pageSize);
    const offset = Math.max(0, filter.page - 1) * pageSize;
    const rows = this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS.split(", ")
        .map((column) => `c.${column}`)
        .join(", ")}
         FROM typecho_contents c
        WHERE ${whereSql}
        ORDER BY c.created DESC, c.cid DESC LIMIT ? OFFSET ?`,
      ...bindings,
      pageSize,
      offset,
    );
    return { rows, total };
  }

  setStatusMany(cids: readonly number[], status: string): number {
    let changed = 0;
    this.db.transactionSync(() => {
      for (const group of chunk(cids, 80)) {
        const placeholders = group.map(() => "?").join(", ");
        const result = this.db.run(
          `UPDATE typecho_contents SET status = ?, modified = ? WHERE cid IN (${placeholders})`,
          status,
          Math.floor(Date.now() / 1000),
          ...group,
        );
        changed += result.rowsWritten;
      }
    });
    return changed;
  }

  deleteMany(cids: readonly number[]): number {
    let deleted = 0;
    this.db.transactionSync(() => {
      for (const cid of cids) {
        this.delete(cid);
        deleted += 1;
      }
    });
    return deleted;
  }

  listPostsByMeta(mid: number, limit: number, offset: number, now = defaultNow()): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS.split(", ").map((c) => `c.${c}`).join(", ")}
         FROM typecho_contents c
         JOIN typecho_relationships r ON r.cid = c.cid
        WHERE r.mid = ? AND c.type = 'post' AND c.status = 'publish' AND c.created <= ?
        ORDER BY c.created DESC, c.cid DESC LIMIT ? OFFSET ?`,
      mid,
      now,
      limit,
      offset,
    );
  }

  countPostsByMeta(mid: number, now = defaultNow()): number {
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_relationships r
         JOIN typecho_contents c ON c.cid = r.cid
        WHERE r.mid = ? AND c.type = 'post' AND c.status = 'publish' AND c.created <= ?`,
      mid,
      now,
    );
    return row?.count ?? 0;
  }

  listPostsByAuthor(uid: number, limit: number, offset: number, now = defaultNow()): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND authorId = ? AND created <= ?
        ORDER BY created DESC, cid DESC LIMIT ? OFFSET ?`,
      uid,
      now,
      limit,
      offset,
    );
  }

  countPostsByAuthor(uid: number, now = defaultNow()): number {
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND authorId = ? AND created <= ?`,
      uid,
      now,
    );
    return row?.count ?? 0;
  }

  private rangeForDate(
    year: number,
    month: number | undefined,
    day: number | undefined,
    timezoneOffsetSeconds: number,
  ): { start: number; end: number } {
    if (month && day) {
      const start = Math.floor(Date.UTC(year, month - 1, day) / 1000) - timezoneOffsetSeconds;
      const end = Math.floor(Date.UTC(year, month - 1, day + 1) / 1000) - timezoneOffsetSeconds;
      return { start, end };
    }
    if (month) {
      const start = Math.floor(Date.UTC(year, month - 1, 1) / 1000) - timezoneOffsetSeconds;
      const end = Math.floor(Date.UTC(year, month, 1) / 1000) - timezoneOffsetSeconds;
      return { start, end };
    }
    const start = Math.floor(Date.UTC(year, 0, 1) / 1000) - timezoneOffsetSeconds;
    const end = Math.floor(Date.UTC(year + 1, 0, 1) / 1000) - timezoneOffsetSeconds;
    return { start, end };
  }

  listPostsByDate(
    year: number,
    month: number | undefined,
    day: number | undefined,
    timezoneOffsetSeconds: number,
    limit: number,
    offset: number,
    now = defaultNow(),
  ): ContentRecord[] {
    const { start, end } = this.rangeForDate(year, month, day, timezoneOffsetSeconds);
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND created >= ? AND created < ? AND created <= ?
        ORDER BY created DESC, cid DESC LIMIT ? OFFSET ?`,
      start,
      end,
      now,
      limit,
      offset,
    );
  }

  countPostsByDate(
    year: number,
    month: number | undefined,
    day: number | undefined,
    timezoneOffsetSeconds: number,
    now = defaultNow(),
  ): number {
    const { start, end } = this.rangeForDate(year, month, day, timezoneOffsetSeconds);
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND created >= ? AND created < ? AND created <= ?`,
      start,
      end,
      now,
    );
    return row?.count ?? 0;
  }

  listPostsByMonth(
    year: number,
    month: number,
    timezoneOffsetSeconds: number,
    limit: number,
    offset: number,
    now = defaultNow(),
  ): ContentRecord[] {
    return this.listPostsByDate(year, month, undefined, timezoneOffsetSeconds, limit, offset, now);
  }

  countPostsByMonth(
    year: number,
    month: number,
    timezoneOffsetSeconds: number,
    now = defaultNow(),
  ): number {
    return this.countPostsByDate(year, month, undefined, timezoneOffsetSeconds, now);
  }

  searchPosts(keyword: string, limit: number, offset: number, now = defaultNow()): ContentRecord[] {
    const like = `%${escapeLike(keyword)}%`;
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND created <= ?
          AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\' OR rendered LIKE ? ESCAPE '\\')
        ORDER BY created DESC, cid DESC LIMIT ? OFFSET ?`,
      now,
      like,
      like,
      like,
      limit,
      offset,
    );
  }

  countSearchPosts(keyword: string, now = defaultNow()): number {
    const like = `%${escapeLike(keyword)}%`;
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_contents
        WHERE type = 'post' AND status = 'publish' AND created <= ?
          AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\' OR rendered LIKE ? ESCAPE '\\')`,
      now,
      like,
      like,
      like,
    );
    return row?.count ?? 0;
  }

  findAdjacentPosts(cid: number, created: number): { older?: ContentRecord; newer?: ContentRecord } {
    const older = this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'post' AND status = 'publish'
          AND (created < ? OR (created = ? AND cid < ?))
        ORDER BY created DESC, cid DESC LIMIT 1`,
      created,
      created,
      cid,
    );
    const newer = this.db.one<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'post' AND status = 'publish'
          AND (created > ? OR (created = ? AND cid > ?))
        ORDER BY created ASC, cid ASC LIMIT 1`,
      created,
      created,
      cid,
    );
    return { older, newer };
  }

  listAttachments(limit: number, offset: number, keyword = ""): AttachmentRecord[] {
    const bindings: SqlStorageValue[] = [];
    let keywordSql = "";
    if (keyword.trim().length > 0) {
      keywordSql = " AND title LIKE ? ESCAPE '\\'";
      bindings.push(`%${escapeLike(keyword.trim())}%`);
    }
    const rows = this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'attachment'${keywordSql}
        ORDER BY cid DESC LIMIT ? OFFSET ?`,
      ...bindings,
      limit,
      offset,
    );
    return rows.map((row) => ({ ...row, attachment: parseAttachmentData(row) }));
  }

  countAttachments(keyword = ""): number {
    const bindings: SqlStorageValue[] = [];
    let keywordSql = "";
    if (keyword.trim().length > 0) {
      keywordSql = " AND title LIKE ? ESCAPE '\\'";
      bindings.push(`%${escapeLike(keyword.trim())}%`);
    }
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_contents WHERE type = 'attachment'${keywordSql}`,
      ...bindings,
    );
    return row?.count ?? 0;
  }

  listAttachmentsForParent(parentCid: number): AttachmentRecord[] {
    const rows = this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
        WHERE type = 'attachment' AND parent = ? ORDER BY cid ASC`,
      parentCid,
    );
    return rows.map((row) => ({ ...row, attachment: parseAttachmentData(row) }));
  }

  updateText(cid: number, text: string): void {
    this.db.run("UPDATE typecho_contents SET text = ? WHERE cid = ? AND type = 'attachment'", text, cid);
  }

  setAttachmentParent(cid: number, parentCid: number): void {
    this.db.run("UPDATE typecho_contents SET parent = ? WHERE cid = ? AND type = 'attachment'", parentCid, cid);
  }
}
