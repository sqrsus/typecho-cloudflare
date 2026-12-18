/**
 * Cache API invalidation list for public HTML routes.
 *
 * The thin Worker shell caches anonymous GET responses in `caches.default`.
 * When content changes inside the DO, the DO cannot reach the Cache API of the
 * edge PoP directly, so it exposes an invalidation manifest that the shell
 * consumes (via /__ops/cache-purge) or that upstream purges can replay.
 */

export interface CacheInvalidation {
  paths: string[];
  reason: string;
  at: number;
}

const MAX_PATHS = 200;

export class CacheInvalidator {
  private pending: string[] = [];
  private lastReason = "content";
  private lastAt = 0;

  /** Queue public paths to purge; paths are normalized to origin-relative form. */
  invalidate(siteOrigin: string, paths: readonly string[], reason = "content"): void {
    const base = siteOrigin.replace(/\/+$/, "");
    for (const path of paths) {
      if (!path) continue;
      const normalized = path.startsWith("http") ? path : `${base}${path.startsWith("/") ? path : `/${path}`}`;
      if (!this.pending.includes(normalized)) this.pending.push(normalized);
      if (this.pending.length >= MAX_PATHS) this.pending.shift();
    }
    this.lastReason = reason;
    this.lastAt = Math.floor(Date.now() / 1000);
  }

  /** Public paths commonly affected by content changes. */
  invalidateContent(siteOrigin: string, cid?: number, reason = "content"): void {
    const paths = ["/", "/feed/", "/feed/comments/"];
    if (cid) paths.push(`/archives/${cid}/`);
    this.invalidate(siteOrigin, paths, reason);
  }

  drain(): CacheInvalidation {
    const paths = this.pending;
    this.pending = [];
    return { paths, reason: this.lastReason, at: this.lastAt };
  }

  peek(): CacheInvalidation {
    return { paths: [...this.pending], reason: this.lastReason, at: this.lastAt };
  }
}
