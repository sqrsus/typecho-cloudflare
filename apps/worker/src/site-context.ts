import type { HookRegistry } from "@typecho-cloudflare/ext";
import type { CommentsRepository } from "./db/comments";
import type { ContentsRepository } from "./db/contents";
import type { Database } from "./db/database";
import type { FieldsRepository } from "./db/fields";
import type { MetasRepository } from "./db/metas";
import type { OptionsRepository } from "./db/options";
import type { RateLimitRepository } from "./db/rate-limits";
import type { UsersRepository } from "./db/users";
import type { CacheInvalidator } from "./ops/cache";

export const GENERATOR = "Typecho 1.3.1-rc";
export const SITE_OBJECT_NAME = "site";

/** Repositories owned by the single SiteDO instance. */
export interface SiteContext {
  readonly db: Database;
  readonly options: OptionsRepository;
  readonly users: UsersRepository;
  readonly contents: ContentsRepository;
  readonly metas: MetasRepository;
  readonly comments: CommentsRepository;
  readonly fields: FieldsRepository;
  readonly rateLimits: RateLimitRepository;
  readonly cache: CacheInvalidator;
  readonly hooks: HookRegistry;
}
