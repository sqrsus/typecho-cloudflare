import type { Database } from "./database";
import { chunk } from "./database";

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

export interface MetaInput {
  name: string;
  slug: string;
  type: "category" | "tag";
  description?: string;
  order?: number;
  parent?: number;
}

export interface MetaRef {
  mid: number;
  name: string;
  slug: string;
}

const META_COLUMNS = `mid, name, slug, type, description, count, "order" AS "order", parent`;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function slugifyName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export class MetasRepository {
  constructor(private readonly db: Database) {}

  list(type: "category" | "tag"): MetaRecord[] {
    return this.db.all<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas
        WHERE type = ? ORDER BY "order" ASC, mid ASC`,
      type,
    );
  }

  listCategories(): MetaRecord[] {
    return this.list("category");
  }

  listTags(): MetaRecord[] {
    return this.list("tag");
  }

  findById(mid: number): MetaRecord | undefined {
    return this.db.one<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas WHERE mid = ? LIMIT 1`,
      mid,
    );
  }

  findBySlug(type: "category" | "tag", slug: string): MetaRecord | undefined {
    return this.db.one<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas WHERE type = ? AND slug = ? LIMIT 1`,
      type,
      slug,
    );
  }

  findByName(type: "category" | "tag", name: string): MetaRecord | undefined {
    return this.db.one<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas WHERE type = ? AND name = ? LIMIT 1`,
      type,
      name,
    );
  }

  create(input: MetaInput): number {
    const order = input.order ?? this.nextOrder(input.type);
    const parent = input.parent ?? 0;
    const baseSlug = slugifyName(input.slug || input.name) || `${input.type}-${order}`;
    let slug = baseSlug;
    let suffix = 1;
    while (this.findBySlug(input.type, slug)) {
      suffix += 1;
      slug = `${baseSlug}-${suffix}`;
    }
    this.db.run(
      `INSERT INTO typecho_metas (name, slug, type, description, count, "order", parent)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
      input.name,
      slug,
      input.type,
      input.description ?? "",
      order,
      parent,
    );
    const row = this.db.one<{ mid: number }>("SELECT last_insert_rowid() AS mid");
    if (!row) throw new Error("Failed to read inserted meta mid");
    return row.mid;
  }

  deleteCategoryAndReassign(mid: number): void {
    this.db.transactionSync(() => {
      const existing = this.findById(mid);
      if (!existing) return;
      this.db.run("DELETE FROM typecho_relationships WHERE mid = ?", mid);
      this.db.run("UPDATE typecho_metas SET parent = ? WHERE parent = ?", existing.parent, mid);
      this.db.run("DELETE FROM typecho_metas WHERE mid = ?", mid);
    });
  }

  listCategoriesWithCounts(): Array<MetaRecord & { childrenCount: number }> {
    return this.db.all<MetaRecord & { childrenCount: number }>(
      `SELECT ${META_COLUMNS},
              (SELECT COUNT(*) FROM typecho_metas ch WHERE ch.type = 'category' AND ch.parent = typecho_metas.mid) AS childrenCount
         FROM typecho_metas WHERE type = 'category' ORDER BY "order" ASC, mid ASC`,
    );
  }

  update(
    mid: number,
    input: { name?: string; slug?: string; description?: string; order?: number; parent?: number },
  ): void {
    const existing = this.findById(mid);
    if (!existing) return;
    let slug = input.slug !== undefined ? slugifyName(input.slug) : existing.slug;
    if (!slug) slug = existing.slug;
    if (slug !== existing.slug) {
      let candidate = slug;
      let suffix = 1;
      while (this.slugExistsExcluding(existing.type as "category" | "tag", candidate, mid)) {
        suffix += 1;
        candidate = `${slug}-${suffix}`;
      }
      slug = candidate;
    }
    this.db.run(
      `UPDATE typecho_metas
          SET name = ?, slug = ?, description = ?, "order" = ?, parent = ?
        WHERE mid = ?`,
      input.name ?? existing.name,
      slug,
      input.description ?? existing.description,
      input.order ?? existing.order,
      input.parent ?? existing.parent,
      mid,
    );
  }

  delete(mid: number): void {
    this.db.run("DELETE FROM typecho_relationships WHERE mid = ?", mid);
    this.db.run("DELETE FROM typecho_metas WHERE mid = ?", mid);
  }

  nextOrder(type: "category" | "tag"): number {
    const row = this.db.one<{ next: number }>(
      `SELECT COALESCE(MAX("order"), 0) + 1 AS next FROM typecho_metas WHERE type = ?`,
      type,
    );
    return row?.next ?? 1;
  }

  /** Recalculate stored counts from currently published posts. */
  refreshCount(mid: number): void {
    this.db.run(
      `UPDATE typecho_metas
          SET count = (
            SELECT COUNT(*) FROM typecho_relationships r
              JOIN typecho_contents c ON c.cid = r.cid
             WHERE r.mid = typecho_metas.mid AND c.type = 'post' AND c.status = 'publish'
          )
        WHERE mid = ?`,
      mid,
    );
  }

  categoryCount(mid: number): number {
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_relationships r
         JOIN typecho_contents c ON c.cid = r.cid
        WHERE r.mid = ? AND c.type = 'post' AND c.status = 'publish'`,
      mid,
    );
    return row?.count ?? 0;
  }

  getRelationshipMids(cid: number): number[] {
    return this.db
      .all<{ mid: number }>("SELECT mid FROM typecho_relationships WHERE cid = ?", cid)
      .map((row) => row.mid);
  }

  setRelationships(cid: number, mids: readonly number[]): void {
    const unique = Array.from(new Set(mids.filter((mid) => Number.isInteger(mid) && mid > 0)));
    this.db.run("DELETE FROM typecho_relationships WHERE cid = ?", cid);
    for (const group of chunk(unique, 60)) {
      for (const mid of group) {
        this.db.run("INSERT OR IGNORE INTO typecho_relationships (cid, mid) VALUES (?, ?)", cid, mid);
      }
    }
  }

  listRefsForContents(cids: readonly number[], type: "category" | "tag"): Map<number, MetaRef[]> {
    const result = new Map<number, MetaRef[]>();
    for (const group of chunk(cids, 80)) {
      const placeholders = group.map(() => "?").join(", ");
      const rows = this.db.all<{ cid: number; mid: number; name: string; slug: string }>(
        `SELECT r.cid, m.mid, m.name, m.slug
           FROM typecho_relationships r
           JOIN typecho_metas m ON m.mid = r.mid
          WHERE r.cid IN (${placeholders}) AND m.type = ?
          ORDER BY m."order" ASC, m.mid ASC`,
        ...group,
        type,
      );
      for (const row of rows) {
        const existing = result.get(row.cid) ?? [];
        existing.push({ mid: row.mid, name: row.name, slug: row.slug });
        result.set(row.cid, existing);
      }
    }
    return result;
  }

  /** Resolve a comma-separated tag string into tag metas, creating missing ones. */
  ensureTags(rawTags: string): MetaRecord[] {
    const names = Array.from(
      new Set(
        rawTags
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0)
          .slice(0, 50),
      ),
    );
    const result: MetaRecord[] = [];
    for (const name of names) {
      let tag = this.findByName("tag", name);
      if (!tag) {
        const mid = this.create({ name: name.slice(0, 100), slug: slugifyName(name) || "tag", type: "tag" });
        tag = this.findById(mid);
      }
      if (tag) result.push(tag);
    }
    return result;
  }

  findByNameOrSlug(type: "category" | "tag", name: string): MetaRecord | undefined {
    return this.findByName(type, name) ?? this.findBySlug(type, name);
  }

  slugExistsExcluding(type: "category" | "tag", slug: string, excludeMid = 0): boolean {
    const row = this.db.one<{ mid: number }>(
      "SELECT mid FROM typecho_metas WHERE type = ? AND slug = ? AND mid <> ? LIMIT 1",
      type,
      slug,
      excludeMid,
    );
    return Boolean(row);
  }

  childCategories(parent: number): MetaRecord[] {
    return this.db.all<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas WHERE type = 'category' AND parent = ? ORDER BY "order" ASC, mid ASC`,
      parent,
    );
  }

  /** Merge source mids into target mid, moving content relationships and child parents. */
  mergeInto(targetMid: number, sourceMids: readonly number[]): void {
    this.db.transactionSync(() => {
      for (const source of sourceMids) {
        if (source === targetMid) continue;
        const cids = this.db
          .all<{ cid: number }>("SELECT cid FROM typecho_relationships WHERE mid = ?", source)
          .map((row) => row.cid);
        this.db.run("DELETE FROM typecho_relationships WHERE mid = ?", source);
        for (const cid of cids) {
          this.db.run("INSERT OR IGNORE INTO typecho_relationships (cid, mid) VALUES (?, ?)", cid, targetMid);
        }
        this.db.run("UPDATE typecho_metas SET parent = ? WHERE parent = ?", targetMid, source);
        this.db.run("DELETE FROM typecho_metas WHERE mid = ?", source);
      }
      this.refreshCount(targetMid);
    });
  }

  updateOrder(orderedMids: readonly number[]): void {
    this.db.transactionSync(() => {
      orderedMids.forEach((mid, index) => {
        this.db.run("UPDATE typecho_metas SET \"order\" = ? WHERE mid = ?", index + 1, mid);
      });
    });
  }

  countPublishedInCategory(mid: number): number {
    const row = this.db.one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM typecho_relationships r
         JOIN typecho_contents c ON c.cid = r.cid
        WHERE r.mid = ? AND c.type = 'post' AND c.status = 'publish'`,
      mid,
    );
    return row?.count ?? 0;
  }

  searchByType(type: "category" | "tag", keyword: string, limit = 100): MetaRecord[] {
    const like = `%${escapeLike(keyword.trim())}%`;
    return this.db.all<MetaRecord>(
      `SELECT ${META_COLUMNS} FROM typecho_metas
        WHERE type = ? AND (name LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')
        ORDER BY "order" ASC, mid ASC LIMIT ?`,
      type,
      like,
      like,
      limit,
    );
  }
}
