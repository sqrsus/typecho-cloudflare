import {
  createRandomToken,
  createSessionToken,
  hashPassword,
  verifyPassword,
} from "@typecho-cloudflare/core";
import type { Hono } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { ensureSeedCsrfToken, verifySeedCsrfToken } from "../auth/csrf";
import {
  REMEMBER_NAME_COOKIE,
  SESSION_TTL_SECONDS,
  REMEMBER_TTL_SECONDS,
  clearSessionCookies,
  getAuthenticatedSession,
  getPasswordIterations,
  safeAdminReferer,
  setRememberedName,
  setSessionCookies,
  unixNow,
} from "../auth/session";
import type { Env } from "../env";
import { getClientIp, readForm } from "../lib/form";
import { formatDate } from "../lib/view";
import { recordAudit } from "../db/database";
import type { SiteContext } from "../site-context";
import { renderAdminDashboard } from "../templates/admin-dashboard";
import { csrfTokenForSession } from "../auth/csrf";
import { renderForbidden, renderLoginPage } from "../templates/admin-login";

const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_FAILURES = 5;
const GENERIC_LOGIN_ERROR = "用户名或密码无效";

function renderLoginError(
  c: Parameters<typeof ensureSeedCsrfToken>[0],
  site: SiteContext,
  data: { referer: string; name: string; error?: string; statusMessage?: string },
  status: 200 | 401 | 422 | 429,
): Promise<Response> | Response {
  return (async () => {
    const csrfToken = await ensureSeedCsrfToken(c);
    c.header("Cache-Control", "no-store");
    return c.html(
      renderLoginPage({
        csrfToken,
        referer: data.referer,
        siteTitle: site.options.getString("title", "Hello World"),
        siteUrl: site.options.getString("siteUrl", new URL(c.req.url).origin),
        name: data.name,
        error: data.error,
        statusMessage: data.statusMessage,
      }),
      status,
    );
  })();
}

export function registerAuthRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.get("/admin/login.php", async (c) => {
    if (!site.options.getBoolean("installed") && site.users.count() === 0) {
      return c.redirect("/install", 302);
    }

    const existing = await getAuthenticatedSession(c, site.users);
    if (existing) {
      return c.redirect("/admin/", 302);
    }

    const csrfToken = await ensureSeedCsrfToken(c);
    c.header("Cache-Control", "no-store");
    return c.html(
      renderLoginPage({
        csrfToken,
        referer: c.req.query("referer") ?? "",
        siteTitle: site.options.getString("title", "Hello World"),
        siteUrl: site.options.getString("siteUrl", new URL(c.req.url).origin),
        name: getCookie(c, REMEMBER_NAME_COOKIE) ?? "",
      }),
    );
  });

  app.post("/action/login", async (c) => {
    if (!site.options.getBoolean("installed") && site.users.count() === 0) {
      return c.redirect("/install", 302);
    }

    const form = await readForm(c);
    const suppliedToken = c.req.query("_") ?? form["_"] ?? "";
    if (!(await verifySeedCsrfToken(c, suppliedToken))) {
      c.header("Cache-Control", "no-store");
      return c.html(renderForbidden("表单验证失败，请刷新页面后重试。"), 403);
    }

    const name = (form.name ?? "").trim();
    const password = form.password ?? "";
    const remember = form.remember === "1";
    const referer = form.referer ?? "";

    if (name.length === 0 || password.length === 0) {
      return renderLoginError(c, site, { referer, name, error: "请输入用户名和密码" }, 422);
    }

    const ip = getClientIp(c);
    const rateKey = `login:${ip}:${name.toLowerCase()}`;
    const now = unixNow();
    const rateState = site.rateLimits.get(rateKey, now);
    if (rateState.count >= LOGIN_MAX_FAILURES) {
      const retryAfter = Math.max(1, rateState.resetAt - now);
      c.header("Retry-After", String(retryAfter));
      return renderLoginError(
        c,
        site,
        { referer, name, error: "尝试次数过多，请稍后再试" },
        429,
      );
    }

    const user = site.users.findForLogin(name);
    let valid = false;
    let needsRehash = false;
    let passwordHash: string | null = null;
    const targetIterations = getPasswordIterations(c.env);

    if (user) {
      const result = await verifyPassword(password, user.password, { iterations: targetIterations });
      valid = result.valid;
      needsRehash = result.needsRehash;
      if (valid && needsRehash) {
        passwordHash = await hashPassword(password, { iterations: targetIterations });
      }
    }

    if (!user || !valid) {
      site.rateLimits.recordFailure(rateKey, now, LOGIN_WINDOW_SECONDS);
      recordAudit(site.db, "admin.login_failed", name, { ip });
      setRememberedName(c, name);
      await site.hooks.doAction("admin.loginFailed", { name, ip });
      return renderLoginError(c, site, { referer, name, error: GENERIC_LOGIN_ERROR }, 401);
    }

    let sessionVersion = user.sessionVersion;
    if (needsRehash && passwordHash) {
      sessionVersion = site.users.updatePassword(user.uid, passwordHash);
    }

    const ttl = remember ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS;
    const token = await createSessionToken(c.env.SESSION_SECRET, {
      uid: user.uid,
      v: sessionVersion,
      iat: now,
      exp: now + ttl,
    });

    if (rateState.count > 0) {
      site.rateLimits.clear(rateKey);
    }
    site.users.updateLogin(user.uid, now, createRandomToken(16));
    recordAudit(site.db, "admin.login", user.name, { ip });
    setSessionCookies(c, { uid: user.uid, token, remember });
    await site.hooks.doAction("admin.loginSucceeded", { uid: user.uid, name: user.name });

    let destination = safeAdminReferer(referer) ?? "/admin/";
    if (destination.startsWith("/admin/login.php")) {
      destination = "/admin/";
    }
    c.header("Cache-Control", "no-store");
    return c.redirect(destination, 302);
  });

  app.get("/admin/logout.php", async (c) => {
    const session = await getAuthenticatedSession(c, site.users);
    clearSessionCookies(c);
    deleteCookie(c, REMEMBER_NAME_COOKIE, { path: "/" });
    if (session) {
      site.users.bumpSessionVersion(session.user.uid);
      recordAudit(site.db, "admin.logout", session.user.name);
    }
    c.header("Cache-Control", "no-store");
    return c.redirect("/admin/login.php", 302);
  });

  app.get("/action/logout", async (c) => {
    const session = await getAuthenticatedSession(c, site.users);
    clearSessionCookies(c);
    if (session) {
      site.users.bumpSessionVersion(session.user.uid);
    }
    c.header("Cache-Control", "no-store");
    return c.redirect("/admin/login.php", 302);
  });

  const adminHandler = async (c: Parameters<typeof getAuthenticatedSession>[0]) => {
    const session = await getAuthenticatedSession(c, site.users);
    if (!session) {
      const referer = new URL(c.req.url).pathname + new URL(c.req.url).search;
      return c.redirect(`/admin/login.php?referer=${encodeURIComponent(referer)}`, 302);
    }
    const csrf = await csrfTokenForSession(c.env.SESSION_SECRET, session.token);
    const timezone = site.options.getNumber("timezone", 28800);
    const format = (stamp: number) => formatDate(stamp, "Y-m-d H:i", timezone);
    const recentPosts = site.contents
      .listPublishedPosts(5, 0)
      .map((post) => ({ cid: post.cid, title: post.title, status: post.status, date: format(post.created) }));
    const recentComments = site.db
      .all<{ coid: number; author: string; text: string; title: string; status: string }>(
        `SELECT c.coid, c.author, c.text, p.title, c.status FROM typecho_comments c
           JOIN typecho_contents p ON p.cid = c.cid ORDER BY c.created DESC, c.coid DESC LIMIT 5`,
      )
      .map((row) => ({ coid: row.coid, author: row.author, text: row.text, postTitle: row.title, status: row.status }));
    const drafts = site.contents.listAdmin("post", { status: "draft", page: 1, pageSize: 1 }).total;
    const stats = {
      posts: site.contents.countPublishedPosts(),
      drafts,
      pages: site.contents.listPublishedPages().length,
      comments: site.comments.countByStatus(),
      pendingComments: site.comments.countByStatus("waiting"),
      categories: site.metas.listCategories().length,
      tags: site.metas.listTags().length,
      attachments: site.contents.countAttachments(),
      users: site.users.count(),
    };
    c.header("Cache-Control", "no-store");
    return c.html(
      renderAdminDashboard({
        csrfToken: csrf,
        screenName: session.user.screenName || session.user.name,
        siteTitle: site.options.getString("title", "Hello World"),
        siteUrl: site.options.getString("siteUrl", new URL(c.req.url).origin),
        stats,
        recentPosts,
        recentComments,
        latestVersion: "1.3.1-rc",
      }),
    );
  };

  app.get("/admin", (c) => c.redirect("/admin/", 302));
  app.get("/admin/", adminHandler);
  app.get("/admin/index.php", adminHandler);
}
