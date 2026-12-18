import type { Env } from "../src/env";

declare module "cloudflare:test" {
  // Makes env bindings typed in tests.
  interface ProvidedEnv extends Env {}
}
