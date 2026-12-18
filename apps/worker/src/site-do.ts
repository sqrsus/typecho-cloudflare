import { DurableObject } from "cloudflare:workers";
import { createRandomToken } from "@typecho-cloudflare/core";
import { createHookRegistry, type HookRegistry } from "@typecho-cloudflare/ext";
import type { Hono } from "hono";
import { createApp } from "./app";
import { CommentsRepository } from "./db/comments";
import { ContentsRepository } from "./db/contents";
import { Database } from "./db/database";
import { FieldsRepository } from "./db/fields";
import { MetasRepository } from "./db/metas";
import { applyMigrations } from "./db/migrations";
import { OptionsRepository } from "./db/options";
import { RateLimitRepository } from "./db/rate-limits";
import { UsersRepository } from "./db/users";
import { createDefaultOptions } from "./defaults";
import type { Env } from "./env";
import { GENERATOR, type SiteContext } from "./site-context";
import { CacheInvalidator } from "./ops/cache";
import { applyHookListeners, registerHookListener } from "./ops/loader";

/**
 * Single Durable Object holding the application and its embedded SQLite
 * database. Fixed names (binding SITE, class SiteDO, object name "site") are
 * intentional: new_sqlite_classes migrations are one-way, so changing them
 * later requires a data migration.
 */
export class SiteDO extends DurableObject<Env> implements SiteContext {
  readonly db: Database;
  readonly options: OptionsRepository;
  readonly users: UsersRepository;
  readonly contents: ContentsRepository;
  readonly metas: MetasRepository;
  readonly comments: CommentsRepository;
  readonly fields: FieldsRepository;
  readonly rateLimits: RateLimitRepository;
  readonly cache: CacheInvalidator = new CacheInvalidator();
  readonly hooks: HookRegistry = createHookRegistry();
  private readonly app: Hono<{ Bindings: Env }>;
  private readonly ready: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    this.db = new Database(ctx.storage);
    this.options = new OptionsRepository(
      this.db,
      createDefaultOptions({
        siteUrl: (env.SITE_URL ?? "http://localhost").replace(/\/+$/, ""),
        secret: createRandomToken(24),
        generator: GENERATOR,
      }),
    );
    this.users = new UsersRepository(this.db);
    this.contents = new ContentsRepository(this.db);
    this.metas = new MetasRepository(this.db);
    this.comments = new CommentsRepository(this.db);
    this.fields = new FieldsRepository(this.db);
    this.rateLimits = new RateLimitRepository(this.db);
    registerHookListener((hooks) => {
      hooks.addAction("content.saved", ({ cid }) => {
        const origin = this.options.getString("siteUrl", "");
        this.cache.invalidateContent(origin, cid, "content.saved");
      });
    });
    applyHookListeners(this.hooks);
    this.app = createApp(this);

    this.ready = ctx.blockConcurrencyWhile(async () => {
      const result = applyMigrations(ctx.storage);
      if (result.applied.length > 0) {
        console.log(
          JSON.stringify({ event: "schema_migrated", from: result.from, to: result.to, applied: result.applied }),
        );
      }
      this.options.load();
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    return this.app.fetch(request, this.env);
  }
}
