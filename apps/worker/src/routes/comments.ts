import type { Context, Hono } from "hono";
import { setCookie } from "hono/cookie";
import { ensureSeedCsrfToken, verifySeedCsrfToken } from "../auth/csrf";
import { getAuthenticatedUser } from "../auth/session";
import { getClientIp } from "../lib/form";
import type { Env } from "../env";
import { readFormValues } from "../lib/form";
import { recordAudit } from "../db/database";
import type { SiteContext } from "../site-context";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_PATTERN = /^https?:\/\/[^\s]+$/i;
const XSS_PATTERN = /[<>"']/;

function rememberCookie(c: Context, name: string, value: string): void {
  setCookie(c, name, value, { path: "/", maxAge: 30 * 24 * 60 * 60, sameSite: "Lax" });
}

export function registerCommentRoutes(app: Hono<{ Bindings: Env }>, site: SiteContext): void {
  app.post("/archives/:cid/comment", async (c) => {
    const cid = Number.parseInt(c.req.param("cid"), 10);
    if (!Number.isSafeInteger(cid) || cid <= 0) return c.html("Not found", 404);
    const row = site.contents.findViewableById(cid);
    if (!row || row.allowComment !== "1") return c.html("Forbidden", 403);

    const ip = getClientIp(c);
    const now = Math.floor(Date.now() / 1000);
    const user = await getAuthenticatedUser(c, site.users);
    const editor = Boolean(user);
    if (!editor && site.options.getBoolean("commentsPostIntervalEnable", true)) {
      const latest = site.comments.findLatestByIp(cid, ip);
      if (
        latest &&
        now > latest.created &&
        now - latest.created < site.options.getNumber("commentsPostInterval", 60)
      ) {
        return c.html("对不起, 您的发言过于频繁, 请稍候再次发布.", 403);
      }
    }

    const form = await readFormValues(c);
    const token = form["_"]?.[0] ?? "";
    if (!(await verifySeedCsrfToken(c, token))) {
      return c.html("表单验证失败，请刷新页面后重试。", 403);
    }

    const author = (user ? user.screenName || user.name : (form.author?.[0] ?? "").trim()).slice(0, 150);
    const mail = (user ? user.mail : (form.mail?.[0] ?? "").trim()).slice(0, 150);
    let url = (user ? user.url : (form.url?.[0] ?? "").trim()).slice(0, 255);
    const text = (form.text?.[0] ?? "").trim();
    const parent = Number.parseInt(form.parent?.[0] ?? "", 10) || 0;

    const errors: string[] = [];
    if (!author) errors.push("必须填写用户名");
    else if (XSS_PATTERN.test(author)) errors.push("请不要在用户名中使用特殊字符");
    else if (!user && site.users.findForLogin(author)) {
      errors.push("您所使用的用户名已经被注册,请登录后再次提交");
    }
    if (site.options.getBoolean("commentsRequireMail", true) && !user && !mail) errors.push("必须填写电子邮箱地址");
    else if (mail && !EMAIL_PATTERN.test(mail)) errors.push("邮箱地址不合法");
    if (site.options.getBoolean("commentsRequireUrl", false) && !user && !url) errors.push("必须填写个人主页");
    else if (url && !URL_PATTERN.test(url)) errors.push("个人主页地址格式错误");
    if (!text) errors.push("必须填写评论内容");
    if (!user && site.options.getBoolean("commentsAntiSpam", true) && site.comments.findDuplicate(cid, author, text, "comment")) {
      errors.push("禁止重复提交");
    }
    if (parent > 0) {
      const parentRow = site.comments.findById(parent);
      if (!site.options.getBoolean("commentsThreaded", true) || !parentRow || parentRow.cid !== cid) {
        errors.push("父级评论不存在");
      }
    }

    if (errors.length > 0) {
      rememberCookie(c, "__typecho_remember_author", author);
      rememberCookie(c, "__typecho_remember_mail", mail);
      rememberCookie(c, "__typecho_remember_url", url);
      rememberCookie(c, "__typecho_remember_text", text);
      return c.html(errors.join("\n"), 422);
    }
    if (url && !URL_PATTERN.test(url)) url = `https://${url}`;

    const whitelist = !site.options.getBoolean("commentsRequireModeration", false) &&
      site.options.getBoolean("commentsWhitelist", false);
    const approved = whitelist && site.comments.hasApprovedByAuthorMail(author, mail);
    const status = approved || (!whitelist && !site.options.getBoolean("commentsRequireModeration", false)) ? "approved" : "waiting";

    const coid = site.comments.insert({
      cid,
      created: now,
      author,
      authorId: user?.uid ?? 0,
      ownerId: row.authorId,
      mail: mail || null,
      url: url || null,
      ip,
      agent: c.req.header("User-Agent")?.slice(0, 255) ?? null,
      text,
      type: "comment",
      status,
      parent: parent > 0 ? parent : 0,
    });
    site.comments.refreshContentCount(cid);
    if (!user) {
      rememberCookie(c, "__typecho_remember_author", author);
      rememberCookie(c, "__typecho_remember_mail", mail);
      rememberCookie(c, "__typecho_remember_url", url);
    }
    site.cache.invalidateContent(site.options.getString("siteUrl", ""), cid, "comment.submitted");
    recordAudit(site.db, "comment.submitted", author, { coid, cid, status });
    await site.hooks.doAction("comment.submitted", { coid, cid, author, mail, url, text, parent, status });
    c.header("Cache-Control", "no-store");
    const permalink = (site.options.getString("siteUrl", "") || new URL(c.req.url).origin).replace(/\/+$/, "");
  return c.redirect(`${permalink}/archives/${cid}/#comment-${coid}`, 302);
  });
}
