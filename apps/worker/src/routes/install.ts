import {
  hashPassword,
} from "@typecho-cloudflare/core";
import type { Context } from "hono";
import { getPasswordIterations, unixNow } from "../auth/session";
import { ensureSeedCsrfToken, verifySeedCsrfToken } from "../auth/csrf";
import type { Env } from "../env";
import { readForm } from "../lib/form";
import { recordAudit } from "../db/database";
import type { SiteContext } from "../site-context";
import {
  renderInstallLocked,
  renderInstallPage,
  renderInstallSuccess,
  type InstallTemplateData,
} from "../templates/install";
import { renderForbidden } from "../templates/admin-login";

class AlreadyInstalledError extends Error {}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[^\s<>"'&/\\]+$/u;

function isInstalled(site: SiteContext): boolean {
  return site.users.count() > 0 || site.options.getBoolean("installed");
}

function canonicalSiteUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function registerInstallRoutes(app: import("hono").Hono<{ Bindings: Env }>, site: SiteContext): void {
  const renderForm = async (
    c: Context<{ Bindings: Env }>,
    data: Omit<InstallTemplateData, "csrfToken">,
    status: 200 | 403 | 422 = 200,
  ): Promise<Response> => {
    const csrfToken = await ensureSeedCsrfToken(c);
    c.header("Cache-Control", "no-store");
    return c.html(renderInstallPage({ ...data, csrfToken }), status);
  };

  app.get("/install", async (c) => {
    if (isInstalled(site)) {
      c.header("Cache-Control", "no-store");
      return c.html(renderInstallLocked(), 404);
    }
    return renderForm(c, {
      siteUrl: c.env.SITE_URL?.replace(/\/+$/, "") ?? new URL(c.req.url).origin,
      userName: "",
      userMail: "",
      fieldErrors: {},
    });
  });

  app.get("/install.php", (c) => c.redirect("/install", 302));

  app.post("/install", async (c) => {
    if (isInstalled(site)) {
      c.header("Cache-Control", "no-store");
      return c.html(renderInstallLocked(), 404);
    }

    const form = await readForm(c);
    const suppliedToken = form["_"] ?? "";
    if (!(await verifySeedCsrfToken(c, suppliedToken))) {
      c.header("Cache-Control", "no-store");
      return c.html(renderForbidden("表单验证失败，请刷新页面后重试。"), 403);
    }

    const rawSiteUrl = (form.userUrl ?? "").trim();
    const userName = (form.userName ?? "").trim();
    const userPassword = form.userPassword ?? "";
    const userMail = (form.userMail ?? "").trim();

    const fieldErrors: Record<string, string> = {};
    const siteUrl = canonicalSiteUrl(rawSiteUrl);
    if (!siteUrl) {
      fieldErrors.userUrl = "请填写站点根地址，例如 https://example.com";
    }
    if (userName.length === 0) {
      fieldErrors.userName = "必须填写用户名称";
    } else if (Array.from(userName).length > 32) {
      fieldErrors.userName = "用户名长度超过限制, 请不要超过 32 个字符";
    } else if (!USERNAME_PATTERN.test(userName)) {
      fieldErrors.userName = "请不要在用户名中使用空白或特殊字符";
    }
    if (userPassword.length < 8) {
      fieldErrors.userPassword = "请填写至少 8 个字符的登录密码";
    } else if (userPassword.length > 200) {
      fieldErrors.userPassword = "登录密码过长";
    }
    if (userMail.length === 0) {
      fieldErrors.userMail = "必须填写电子邮箱";
    } else if (userMail.length > 200 || !EMAIL_PATTERN.test(userMail)) {
      fieldErrors.userMail = "电子邮箱格式错误";
    }

    if (Object.keys(fieldErrors).length > 0 || !siteUrl) {
      return renderForm(
        c,
        {
          siteUrl: rawSiteUrl,
          userName,
          userMail,
          fieldErrors,
        },
        422,
      );
    }

    const iterations = getPasswordIterations(c.env);
    const passwordHash = await hashPassword(userPassword, { iterations });
    const generator = site.options.getString("generator", "Typecho 1.3.1-rc");
    const defaultCategoryId = 1;

    try {
      const snapshots: { cid: number; title: string }[] = [];
      site.db.transactionSync(() => {
        if (site.users.count() > 0) {
          throw new AlreadyInstalledError();
        }

        const now = unixNow();
        const uid = site.users.createAdmin({
          name: userName,
          passwordHash,
          mail: userMail,
          url: siteUrl,
          now,
        });

        site.db.run(
          `INSERT INTO typecho_metas (name, slug, type, description, count, "order", parent)
           VALUES ('默认分类', 'default', 'category', '只是一个默认分类', 1, 0, 0)`,
        );
        const categoryRow = site.db.one<{ mid: number }>("SELECT last_insert_rowid() AS mid");
        const mid = categoryRow?.mid ?? defaultCategoryId;

        const welcomeText = "<!--markdown-->如果您看到这篇文章,表示您的 blog 已经安装成功.";
        const welcomeHtml = "<p>如果您看到这篇文章,表示您的 blog 已经安装成功.</p>";
        const postCid = site.contents.insert({
          title: "欢迎使用 Typecho",
          slug: "start",
          created: now,
          modified: now,
          text: welcomeText,
          rendered: welcomeHtml,
          excerpt: welcomeHtml,
          authorId: uid,
          type: "post",
          status: "publish",
          commentsNum: 1,
          allowComment: "1",
          allowPing: "1",
          allowFeed: "1",
          parent: 0,
        });
        snapshots.push({ cid: postCid, title: "欢迎使用 Typecho" });

        const aboutText = "<!--markdown-->本页面由 Typecho 创建, 这只是个测试页面.";
        const aboutHtml = "<p>本页面由 Typecho 创建, 这只是个测试页面.</p>";
        const pageCid = site.contents.insert({
          title: "关于",
          slug: "start-page",
          created: now,
          modified: now,
          text: aboutText,
          rendered: aboutHtml,
          excerpt: aboutHtml,
          order: 0,
          authorId: uid,
          type: "page",
          status: "publish",
          commentsNum: 0,
          allowComment: "1",
          allowPing: "1",
          allowFeed: "1",
          parent: 0,
        });
        snapshots.push({ cid: pageCid, title: "关于" });

        site.db.run(
          "INSERT INTO typecho_relationships (cid, mid) VALUES (?, ?)",
          postCid,
          mid,
        );

        site.db.run(
          `INSERT INTO typecho_comments
            (cid, created, author, authorId, ownerId, mail, url, ip, agent, text, type, status, parent)
           VALUES (?, ?, 'Typecho', 0, ?, NULL, 'https://typecho.org', '127.0.0.1', ?, '欢迎加入 Typecho 大家族', 'comment', 'approved', 0)`,
          postCid,
          now,
          uid,
          generator,
        );

        site.options.setMany({
          installed: true,
          siteUrl,
          defaultCategory: mid,
        });
        site.options.save();
        recordAudit(site.db, "site.installed", userName, { siteUrl });
      });

      await site.hooks.doAction("content.saved", {
        cid: snapshots[0]?.cid,
        title: "欢迎使用 Typecho",
        slug: "start",
        text: "<!--markdown-->如果您看到这篇文章,表示您的 blog 已经安装成功.",
        type: "post",
        status: "publish",
        authorId: 1,
      });
    } catch (error) {
      if (error instanceof AlreadyInstalledError) {
        c.header("Cache-Control", "no-store");
        return c.html(renderInstallLocked(), 404);
      }
      throw error;
    }

    c.header("Cache-Control", "no-store");
    return c.html(
      renderInstallSuccess({
        userName,
        password: userPassword,
        loginUrl: `${siteUrl}/admin/login.php`,
        siteUrl: `${siteUrl}/`,
      }),
    );
  });
}
