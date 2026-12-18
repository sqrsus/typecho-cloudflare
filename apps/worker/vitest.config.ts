import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      isolatedStorage: true,
      singleWorker: true,
      wrangler: {
        configPath: "./wrangler.jsonc",
      },
      miniflare: {
        bindings: {
          SESSION_SECRET: "test-only-session-secret-change-me-0123456789abcdef",
          ADMIN_RECOVERY_TOKEN: "test-recovery-token-0123456789abcdef",
          PBKDF2_ITERATIONS: "1000",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
