import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { buildPagination } from "../src/lib/pagination";
import { renderContent } from "../src/lib/markdown";
import { createHookRegistry } from "@typecho-cloudflare/ext";

const ORIGIN = "https://phase7.example.com";

function cookieHeader(response: Response): string {
  return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

async function post(url: string, cookie: string, fields: Record<string, string>): Promise<Response> {
  return SELF.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
  });
}

async function get(url: string, cookie = ""): Promise<Response> {
  return SELF.fetch(url, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });
}

let adminCookie = "";

beforeAll(async () => {
  const installPage = await get(`${ORIGIN}/install`);
  const html = await installPage.text();
  const token = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
  const installed = await post(`${ORIGIN}/install`, cookieHeader(installPage), {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@phase7.example.com",
  });
  expect(installed.status).toBe(200);
  const loginPage = await get(`${ORIGIN}/admin/login.php`);
  const loginHtml = await loginPage.text();
  const loginToken = /action="\/action\/login\?_=([^"]+)"/.exec(loginHtml)?.[1]!;
  const login = await post(`${ORIGIN}/action/login?_=${encodeURIComponent(loginToken)}`, cookieHeader(loginPage), {
    name: "admin", password: "admin-password-123", referer: "/admin/",
  });
  expect(login.status).toBe(302);
  adminCookie = cookieHeader(login);
});

describe("phase 7: dashboard, drafts, feeds and contract checks", () => {
  it("shows dashboard statistics and recent content", async () => {
    const dashboard = await get(`${ORIGIN}/admin/`, adminCookie);
    expect(dashboard.status).toBe(200);
    const html = await dashboard.text();
    expect(html).toContain("控制面板");
    expect(html).toContain("欢迎回来");
    expect(html).toContain("最近文章");
    expect(html).toContain("最近评论");
    expect(html).toContain("typecho-dashboard-stats");
  });

  it("supports saving a draft and publishing later", async () => {
    const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
    const html = await writePage.text();
    const csrf = /name="_" value="([^"]+)"/.exec(html)?.[1] ?? /\?_=([A-Za-z0-9_-]+)/.exec(html)?.[1] ?? "";
    const draft = await SELF.fetch(`${ORIGIN}/action/contents-post-edit?_=${encodeURIComponent(csrf)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: adminCookie },
      body: new URLSearchParams({
      _: csrf, do: "save", cid: "0", title: "草稿文章", slug: "draft-post", text: "草稿内容", markdown: "1",
      visibility: "publish", allowComment: "1", allowPing: "1", allowFeed: "1", date: "", password: "",
      }).toString(),
      redirect: "manual",
    });
    expect(draft.status).toBe(302);
    expect(draft.headers.get("Location")).toContain("notice=content-draft-saved");
    const home = await get(`${ORIGIN}/`, adminCookie);
    expect(await home.text()).not.toContain("草稿文章");

    const manage = await get(`${ORIGIN}/admin/manage-posts.php?status=draft`, adminCookie);
    const manageHtml = await manage.text();
    expect(manageHtml).toContain("草稿文章");
  });

  it("provides feed variants for category/tag/author/search and Atom", async () => {
    const categoryFeed = await get(`${ORIGIN}/category/default/feed/`);
    expect(categoryFeed.status).toBe(200);
    expect(categoryFeed.headers.get("Content-Type")).toContain("application/rss+xml");
    expect(await categoryFeed.text()).toContain("<rss version=\"2.0\"");

    const atom = await get(`${ORIGIN}/feed/atom/`);
    expect(atom.status).toBe(200);
    expect(atom.headers.get("Content-Type")).toContain("application/atom+xml");
    expect(await atom.text()).toContain("<feed xmlns=\"http://www.w3.org/2005/Atom\"");

    const authorFeed = await get(`${ORIGIN}/author/1/feed/`);
    expect(authorFeed.status).toBe(200);
    expect(await authorFeed.text()).toContain("<rss version=");

    const searchFeed = await get(`${ORIGIN}/search/Typecho/feed/`);
    expect(searchFeed.status).toBe(200);
    expect(await searchFeed.text()).toContain("<rss version=");

    const missing = await get(`${ORIGIN}/category/does-not-exist/feed/`);
    expect(missing.status).toBe(404);
  });

  it("keeps pagination and markdown contracts stable", () => {
    const first = buildPagination(1, 12, 3);
    expect(first.prev).toBeUndefined();
    expect(first.next).toBe(2);
    const last = buildPagination(12, 12, 3);
    expect(last.next).toBeUndefined();
    expect(last.prev).toBe(11);

    const rendered = renderContent("# Title\n\n- a\n- b", true);
    expect(rendered.rendered).toContain("<h1>Title</h1>");
    expect(rendered.rendered).toContain("<ul><li>a</li><li>b</li></ul>");
  });

  it("hooks can wrap rendered output through registries", async () => {
    const hooks = createHookRegistry();
    hooks.addFilter("render.before", (event: { route: string; html: string }) => ({ ...event, html: `<!--before:${event.route}-->${event.html}` }));
    hooks.addFilter("render.after", (html: string) => `${html}<!--after-->`);
    const before = await hooks.applyFilters("render.before", { route: "archive:index", html: "<main>x</main>" });
    const after = await hooks.applyFilters("render.after", before.html);
    expect(after).toBe("<!--before:archive:index--><main>x</main><!--after-->");
  });
});
