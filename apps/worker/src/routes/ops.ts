import { constantTimeEqual, hashPassword } from "@typecho-cloudflare/core";
import type { Context, Hono } from "hono";
import { getPasswordIterations } from "../auth/session";
import type { Env } from "../env";
import type { SiteContext } from "../site-context";

const encoder = new TextEncoder();

function tokenMatches(supplied: string, expected: string): boolean {
  return constantTimeEqual(encoder.encode(supplied), encoder.encode(expected));
}

/**
 * Operational admin password recovery. Disabled unless ADMIN_RECOVERY_TOKEN is
 * configured. Not part of the admin UI and never cached.
 *
 * POST /__ops/reset-admin
 * Authorization: Bearer <ADMIN_RECOVERY_TOKEN>
 * {"password": "new password at least 8 chars"}
 */
export function registerOpsRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.post("/__ops/reset-admin", async (c: Context<{ Bindings: Env }>) => {
    c.header("Cache-Control", "no-store");
    const expectedToken = c.env.ADMIN_RECOVERY_TOKEN;
    if (!expectedToken || expectedToken.length < 16) {
      return c.json({ ok: false, error: "not_found" }, 404);
    }

    const authorization = c.req.header("Authorization") ?? "";
    if (!tokenMatches(authorization, `Bearer ${expectedToken}`)) {
      return c.json({ ok: false, error: "unauthorized" }, 401);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "invalid_json" }, 400);
    }
    const password = (body as { password?: unknown } | null)?.password;
    if (typeof password !== "string" || password.length < 8 || password.length > 200) {
      return c.json({ ok: false, error: "invalid_password" }, 422);
    }

    const admin = site.users.findFirstAdmin();
    if (!admin) {
      return c.json({ ok: false, error: "not_installed" }, 409);
    }

    const passwordHash = await hashPassword(password, { iterations: getPasswordIterations(c.env) });
    const sessionVersion = site.users.updatePassword(admin.uid, passwordHash);
    site.db.run("DELETE FROM rate_limits");
    return c.json({ ok: true, uid: admin.uid, sessionVersion });
  });
}
