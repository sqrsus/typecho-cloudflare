export interface Env {
  /** Single Durable Object that owns the SQLite database and all application code. */
  SITE: DurableObjectNamespace;
  /** Static files served directly by Workers Static Assets (free, unmetered). */
  ASSETS: Fetcher;
  /** R2 bucket for uploads and operational backups; public media uses an R2 custom domain. */
  MEDIA: R2Bucket;
  /** HMAC key for session cookies and CSRF tokens. Set with `wrangler secret put`. */
  SESSION_SECRET: string;
  /** When set, enables the token-protected admin password reset endpoint. */
  ADMIN_RECOVERY_TOKEN?: string;
  /** PBKDF2-HMAC-SHA256 iteration count for newly created passwords. */
  PBKDF2_ITERATIONS?: string;
  /** Optional canonical site URL, e.g. https://example.com. Defaults to the request origin. */
  SITE_URL?: string;
  /** Optional public R2 custom domain origin, e.g. https://media.example.com. */
  MEDIA_PUBLIC_URL?: string;
}
