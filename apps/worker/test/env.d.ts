import type { Env } from "../src/env";

declare module "cloudflare:test" {
  // Makes env bindings typed in tests.
  interface ProvidedEnv extends Env {
    SESSION_SECRET: string;
    ADMIN_RECOVERY_TOKEN: string;
    PBKDF2_ITERATIONS: string;
  }
}
