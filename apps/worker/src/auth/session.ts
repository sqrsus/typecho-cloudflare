import {
  DEFAULT_PBKDF2_ITERATIONS,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  verifySessionToken,
} from "@typecho-cloudflare/core";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { UserRecord, UsersRepository } from "../db/users";
import type { Env } from "../env";

export const UID_COOKIE = "__typecho_uid";
export const AUTH_COOKIE = "__typecho_authCode";
export const REMEMBER_NAME_COOKIE = "__typecho_remember_name";
export const REMEMBER_ME_COOKIE = "__typecho_remember_remember";

export const SESSION_TTL_SECONDS = 24 * 60 * 60;
export const REMEMBER_TTL_SECONDS = 30 * 24 * 60 * 60;

type AppContext = Context<{ Bindings: Env }>;

export function unixNow(): number {
  return Math.floor(Date.now() / 1000);
}

export function getPasswordIterations(env: Env): number {
  const parsed = Number.parseInt(env.PBKDF2_ITERATIONS ?? "", 10);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_PBKDF2_ITERATIONS ||
    parsed > MAX_PBKDF2_ITERATIONS
  ) {
    return DEFAULT_PBKDF2_ITERATIONS;
  }
  return parsed;
}

function isSecureRequest(c: AppContext): boolean {
  return new URL(c.req.url).protocol === "https:";
}

export interface AuthenticatedSession {
  user: UserRecord;
  token: string;
}

/**
 * Verifies the signed auth cookie and checks it against the current user row
 * (uid, sessionVersion). Returns null when no/invalid session cookie exists.
 */
export async function getAuthenticatedSession(
  c: AppContext,
  users: UsersRepository,
): Promise<AuthenticatedSession | null> {
  const authToken = getCookie(c, AUTH_COOKIE);
  const uidValue = getCookie(c, UID_COOKIE);
  if (!authToken || !uidValue || !/^\d+$/.test(uidValue)) {
    return null;
  }

  const payload = await verifySessionToken(c.env.SESSION_SECRET, authToken, unixNow());
  if (!payload || String(payload.uid) !== uidValue) {
    return null;
  }

  const user = users.findByUid(payload.uid);
  if (!user || user.sessionVersion !== payload.v) {
    return null;
  }

  return { user, token: authToken };
}

export async function getAuthenticatedUser(
  c: AppContext,
  users: UsersRepository,
): Promise<UserRecord | null> {
  return (await getAuthenticatedSession(c, users))?.user ?? null;
}

export interface SetSessionCookiesInput {
  uid: number;
  token: string;
  remember: boolean;
}

export function setSessionCookies(c: AppContext, input: SetSessionCookiesInput): void {
  const common = {
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: isSecureRequest(c),
  };
  if (input.remember) {
    setCookie(c, UID_COOKIE, String(input.uid), { ...common, maxAge: REMEMBER_TTL_SECONDS });
    setCookie(c, AUTH_COOKIE, input.token, { ...common, maxAge: REMEMBER_TTL_SECONDS });
  } else {
    setCookie(c, UID_COOKIE, String(input.uid), common);
    setCookie(c, AUTH_COOKIE, input.token, common);
  }
}

export function clearSessionCookies(c: AppContext): void {
  const common = {
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: isSecureRequest(c),
  };
  deleteCookie(c, UID_COOKIE, common);
  deleteCookie(c, AUTH_COOKIE, common);
}

export function setRememberedName(c: AppContext, name: string): void {
  setCookie(c, REMEMBER_NAME_COOKIE, name, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureRequest(c),
    maxAge: 30 * 24 * 60 * 60,
  });
}

/**
 * Only allow same-origin absolute paths as post-login redirect targets.
 */
export function safeAdminReferer(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return null;
  }
  try {
    const base = "https://example.invalid";
    const resolved = new URL(raw, base);
    if (resolved.origin !== base) {
      return null;
    }
    if (!resolved.pathname.startsWith("/admin") && !resolved.pathname.startsWith("/action/")) {
      return null;
    }
    return `${resolved.pathname}${resolved.search}`;
  } catch {
    return null;
  }
}
