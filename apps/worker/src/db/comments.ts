import type { Database } from "./database";
import { chunk } from "./database";

export interface CommentRecord {
  coid: number;
  cid: number;
  created: number;
  author: string;
  authorId: number;
  ownerId: number;
  mail: string | null;
  url: string | null;
  ip: string | null;
  agent: string | null;
  text: string;
  type: string;
  status: string;
  parent: number;
}

export interface NewCommentInput {
  cid: number;
  created: number;
  author: string;
  authorId?: number;
  ownerId?: number;
  mail?: string | null;
  url?: string | null;
  ip?: string | null;
  agent?: string | null;
  text: string;
  type?: string;
  status?: string;
  parent?: number;
}

export interface CommentAdminFilter {
  status?: string;
  cid?: number;
  keyword?: string;
  page: number;
  pageSize: number;
}

export interface CommentWithPost extends CommentRecord {
  postTitle: string;
  postSlug: string;
  postType: string;
}

const COMMENT_COLUMNS = `coid, cid, created, author, authorId, ownerId, mail, url, ip, agent, text, type, status, parent`;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export class CommentsRepository {
  constructor(private readonly db: Database) {}

  findById(coid: number): CommentRecord | undefined {
    return this.db.one<CommentRecord>(
      `SELECT ${COMMENT_COLUMNS} FROM typecho_comments WHERE coid = ? LIMIT 1`,
      coid,
    );
  }

  listApprovedForContent(cid: number): CommentRecord[] {
    return this.db.all<CommentRecord>(
      `SELECT ${COMMENT_COLUMNS} FROM typecho_comments
        WHERE cid = ? AND status = 'approved' AND type = 'comment'
        ORDER BY created ASC, coid ASC`,
      cid,
    );
  }

  listAllForContent(cid: number): CommentRecord[] {
    return this.db.all<CommentRecord>(
      `SELECT ${COMMENT_COLUMNS} FROM typecho_comments
        WHERE cid = ? AND type = 'comment'
        ORDER BY created ASC, coid ASC`,
      cid,
    );
  }

  countApprovedForContent(cid: number): number {
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_comments
        WHERE cid = ? AND status = 'approved' AND type = 'comment'`,
      cid,
    );
    return row?.count ?? 0;
  }

  countByStatus(status?: string, cid?: number): number {
    const where: string[] = ["type = 'comment'"];
    const bindings: SqlStorageValue[] = [];
    if (status) {
      where.push("status = ?");
      bindings.push(status);
    }
    if (cid) {
      where.push("cid = ?");
      bindings.push(cid);
    }
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_comments WHERE ${where.join(" AND ")}`,
      ...bindings,
    );
    return row?.count ?? 0;
  }

  findLatestByIp(cid: number, ip: string): CommentRecord | undefined {
    return this.db.one<CommentRecord>(
      `SELECT ${COMMENT_COLUMNS} FROM typecho_comments
        WHERE cid = ? AND ip = ? ORDER BY created DESC, coid DESC LIMIT 1`,
      cid,
      ip,
    );
  }

  hasApprovedByAuthorMail(author: string, mail: string): boolean {
    const row = this.db.one<{ coid: number }>(
      `SELECT coid FROM typecho_comments
        WHERE author = ? AND mail = ? AND status = 'approved' LIMIT 1`,
      author,
      mail,
    );
    return Boolean(row);
  }

  findDuplicate(cid: number, author: string, text: string, type: string): boolean {
    const row = this.db.one<{ coid: number }>(
      `SELECT coid FROM typecho_comments
        WHERE cid = ? AND author = ? AND text = ? AND type = ? LIMIT 1`,
      cid,
      author,
      text,
      type,
    );
    return Boolean(row);
  }

  insert(input: NewCommentInput): number {
    this.db.run(
      `INSERT INTO typecho_comments
        (cid, created, author, authorId, ownerId, mail, url, ip, agent, text, type, status, parent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.cid,
      input.created,
      input.author,
      input.authorId ?? 0,
      input.ownerId ?? 0,
      input.mail ?? null,
      input.url ?? null,
      input.ip ?? null,
      input.agent ?? null,
      input.text,
      input.type ?? "comment",
      input.status ?? "approved",
      input.parent ?? 0,
    );
    const row = this.db.one<{ coid: number }>("SELECT last_insert_rowid() AS coid");
    if (!row) throw new Error("Failed to read inserted comment coid");
    return row.coid;
  }

  updateStatus(coids: readonly number[], status: string, cid?: number): number {
    let changed = 0;
    this.db.transactionSync(() => {
      for (const coid of coids) {
        const existing = this.findById(coid);
        if (!existing) continue;
        if (cid && existing.cid !== cid) continue;
        if (existing.status === status) continue;
        this.db.run("UPDATE typecho_comments SET status = ? WHERE coid = ?", status, coid);
        this.refreshContentCount(existing.cid);
        changed += 1;
      }
    });
    return changed;
  }

  delete(coids: readonly number[], cid?: number): number {
    let deleted = 0;
    this.db.transactionSync(() => {
      for (const coid of coids) {
        const existing = this.findById(coid);
        if (!existing) continue;
        if (cid && existing.cid !== cid) continue;
        this.db.run("UPDATE typecho_comments SET parent = 0 WHERE parent = ?", coid);
        this.db.run("DELETE FROM typecho_comments WHERE coid = ?", coid);
        this.refreshContentCount(existing.cid);
        deleted += 1;
      }
    });
    return deleted;
  }

  deleteSpam(cid?: number): number {
    const where = ["status = 'spam'"];
    const bindings: SqlStorageValue[] = [];
    if (cid) {
      where.push("cid = ?");
      bindings.push(cid);
    }
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_comments WHERE ${where.join(" AND ")}`,
      ...bindings,
    );
    if (!row?.count) return 0;
    this.db.run(`DELETE FROM typecho_comments WHERE ${where.join(" AND ")}`, ...bindings);
    if (cid) {
      this.refreshContentCount(cid);
    } else {
      this.db.run(
        `UPDATE typecho_contents
            SET commentsNum = (SELECT COUNT(*) FROM typecho_comments c
                                WHERE c.cid = typecho_contents.cid AND c.status = 'approved')`,
      );
    }
    return row.count;
  }

  updateText(coid: number, input: { author: string; mail: string; url: string; text: string; created?: number }): void {
    const existing = this.findById(coid);
    if (!existing) return;
    this.db.run(
      `UPDATE typecho_comments
          SET author = ?, mail = ?, url = ?, text = ?, created = ?
        WHERE coid = ?`,
      input.author,
      input.mail || null,
      input.url || null,
      input.text,
      input.created ?? existing.created,
      coid,
    );
  }

  refreshContentCount(cid: number): void {
    this.db.run(
      `UPDATE typecho_contents
          SET commentsNum = (SELECT COUNT(*) FROM typecho_comments
                              WHERE cid = ? AND status = 'approved' AND type = 'comment')
        WHERE cid = ?`,
      cid,
      cid,
    );
  }

  listForContentRecent(cid: number, limit = 10): CommentRecord[] {
    return this.db.all<CommentRecord>(
      `SELECT ${COMMENT_COLUMNS} FROM typecho_comments
        WHERE cid = ? AND status = 'approved' AND type = 'comment'
        ORDER BY created DESC, coid DESC LIMIT ?`,
      cid,
      limit,
    );
  }

  listAdmin(filter: CommentAdminFilter): { rows: CommentWithPost[]; total: number } {
    const where: string[] = ["c.type = 'comment'"];
    const bindings: SqlStorageValue[] = [];
    if (filter.status) {
      where.push("c.status = ?");
      bindings.push(filter.status);
    }
    if (filter.cid) {
      where.push("c.cid = ?");
      bindings.push(filter.cid);
    }
    const keyword = (filter.keyword ?? "").trim();
    if (keyword) {
      const like = `%${escapeLike(keyword)}%`;
      where.push("(c.author LIKE ? ESCAPE '\\' OR c.text LIKE ? ESCAPE '\\' OR c.mail LIKE ? ESCAPE '\\')");
      bindings.push(like, like, like);
    }
    const whereSql = where.join(" AND ");
    const countRow = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_comments c WHERE ${whereSql}`,
      ...bindings,
    );
    const total = countRow?.count ?? 0;
    const pageSize = Math.max(1, filter.pageSize);
    const offset = Math.max(0, filter.page - 1) * pageSize;
    const rows = this.db.all<CommentWithPost>(
      `SELECT c.coid, c.cid, c.created, c.author, c.authorId, c.ownerId, c.mail, c.url,
              c.ip, c.agent, c.text, c.type, c.status, c.parent,
              p.title AS postTitle, p.slug AS postSlug, p.type AS postType
         FROM typecho_comments c
         LEFT JOIN typecho_contents p ON p.cid = c.cid
        WHERE ${whereSql}
        ORDER BY c.created DESC, c.coid DESC LIMIT ? OFFSET ?`,
      ...bindings,
      pageSize,
      offset,
    );
    return { rows, total };
  }

  deleteForContents(cids: readonly number[]): void {
    for (const group of chunk(cids, 80)) {
      const placeholders = group.map(() => "?").join(", ");
      this.db.run(`DELETE FROM typecho_comments WHERE cid IN (${placeholders})`, ...group);
    }
  }
}
