import { createCsrfToken, createRandomToken, verifyCsrfToken } from "@typecho-cloudflare/core";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Env } from "../env";

export const CSRF_SEED_COOKIE = "__typecho_csrf_seed";
const SEED_TTL_SECONDS = 24 * 60 * 60;

function isSecureRequest(c: Context<{ Bindings: Env }>): boolean {
  return new URL(c.req.url).protocol === "https:";
}

/**
 * Returns a CSRF token bound to a random browser cookie, creating the cookie on
 * first use. Used by unauthenticated forms (install, login).
 */
export async function ensureSeedCsrfToken(c: Context<{ Bindings: Env }>): Promise<string> {
  let seed = getCookie(c, CSRF_SEED_COOKIE);
  if (!seed || !/^[A-Za-z0-9_-]{16,64}$/.test(seed)) {
    seed = createRandomToken(24);
    setCookie(c, CSRF_SEED_COOKIE, seed, {
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecureRequest(c),
      maxAge: SEED_TTL_SECONDS,
    });
  }
  return createCsrfToken(c.env.SESSION_SECRET, `seed:${seed}`);
}

export async function verifySeedCsrfToken(
  c: Context<{ Bindings: Env }>,
  supplied: string,
): Promise<boolean> {
  const seed = getCookie(c, CSRF_SEED_COOKIE);
  if (!seed) {
    return false;
  }
  return verifyCsrfToken(c.env.SESSION_SECRET, `seed:${seed}`, supplied);
}

/** CSRF binding for authenticated admin forms, tied to the session cookie value. */
export async function csrfTokenForSession(secret: string, sessionToken: string): Promise<string> {
  return createCsrfToken(secret, `session:${sessionToken}`);
}

export async function verifySessionCsrfToken(
  secret: string,
  sessionToken: string,
  supplied: string,
): Promise<boolean> {
  return verifyCsrfToken(secret, `session:${sessionToken}`, supplied);
}
