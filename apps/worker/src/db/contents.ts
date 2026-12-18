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
  type: "post" | "page" | string;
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
  type: "post" | "page";
  status: string;
  commentsNum?: number;
  allowComment?: "0" | "1";
  allowPing?: "0" | "1";
  allowFeed?: "0" | "1";
  parent?: number;
}

export interface CategoryRecord {
  mid: number;
  name: string;
  slug: string;
  description: string;
  count: number;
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

const CONTENT_COLUMNS = `cid, title, slug, created, modified, text, rendered, excerpt, "order" AS "order", authorId, template, type, status, password, commentsNum, allowComment, allowPing, allowFeed, parent`;

export class ContentsRepository {
  constructor(private readonly db: Database) {}

  listPublishedPosts(limit: number, offset = 0): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE type = 'post' AND status = 'publish'
       ORDER BY created DESC, cid DESC LIMIT ? OFFSET ?`,
      limit,
      offset,
    );
  }

  countPublishedPosts(): number {
    const row = this.db.one<{ count: number }>(
      "SELECT COUNT(*) AS count FROM typecho_contents WHERE type = 'post' AND status = 'publish'",
    );
    return row?.count ?? 0;
  }

  listPublishedPages(): ContentRecord[] {
    return this.db.all<ContentRecord>(
      `SELECT ${CONTENT_COLUMNS} FROM typecho_contents
       WHERE type = 'page' AND status = 'publish'
       ORDER BY "order" ASC, created DESC, cid DESC`,
    );
  }

  listRecentPosts(limit: number): Array<Pick<ContentRecord, "cid" | "title" | "slug" | "created">> {
    return this.db.all(
      `SELECT cid, title, slug, created FROM typecho_contents
       WHERE type = 'post' AND status = 'publish'
       ORDER BY created DESC, cid DESC LIMIT ?`,
      limit,
    );
  }

  listCategories(): CategoryRecord[] {
    return this.db.all<CategoryRecord>(
      `SELECT mid, name, slug, description, count
       FROM typecho_metas WHERE type = 'category'
       ORDER BY "order" ASC, mid ASC`,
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
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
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
}
