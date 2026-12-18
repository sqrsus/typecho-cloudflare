import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const ORIGIN = "https://phase2.example.com";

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

async function setup(): Promise<string> {
  const installPage = await SELF.fetch(`${ORIGIN}/install`);
  const html = await installPage.text();
  const token = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
  const cookie = cookieHeader(installPage);
  const result = await post(`${ORIGIN}/install`, cookie, {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@phase2.example.com",
  });
  expect(result.status).toBe(200);
  const loginPage = await SELF.fetch(`${ORIGIN}/admin/login.php`);
  const loginHtml = await loginPage.text();
  const loginToken = /action="\/action\/login\?_=([^"]+)"/.exec(loginHtml)?.[1]!;
  const login = await post(`${ORIGIN}/action/login?_=${encodeURIComponent(loginToken)}`, cookieHeader(loginPage), {
    name: "admin", password: "admin-password-123", referer: "/admin/",
  });
  expect(login.status).toBe(302);
  return cookieHeader(login);
}

describe("phase 2 vertical slice", () => {
  let adminCookie = "";
  beforeAll(async () => { adminCookie = await setup(); });

  it("serves the default theme home page with RSS links", async () => {
    const home = await SELF.fetch(`${ORIGIN}/`);
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(html).toContain("欢迎使用 Typecho");
    expect(html).toContain("文章 RSS");
  });

  it("serves RSS 2.0 feed", async () => {
    const feed = await SELF.fetch(`${ORIGIN}/feed/`);
    expect(feed.status).toBe(200);
    expect(feed.headers.get("Content-Type")).toContain("application/rss+xml");
    expect(await feed.text()).toContain("<rss version=\"2.0\"");
  });

  it("renders the authenticated admin write page", async () => {
    const page = await SELF.fetch(`${ORIGIN}/admin/write-post.php`, { headers: { Cookie: adminCookie } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("写文章");
    expect(html).toContain("name=\"title\"");
  });

  it("writes a post that appears on the home page", async () => {
    const page = await SELF.fetch(`${ORIGIN}/admin/write-post.php`, { headers: { Cookie: adminCookie } });
    const html = await page.text();
    const csrf = /\?_=([A-Za-z0-9_-]+)/.exec(html)?.[1] ?? /name="_" value="([^"]+)"/.exec(html)?.[1];
    expect(csrf).toBeTruthy();
    const saved = await post(`${ORIGIN}/action/contents-post-edit?_=${encodeURIComponent(csrf!)}`, adminCookie, {
      do: "publish", cid: "0", title: "测试文章", slug: "test-post", text: "**Hello** from phase 2", markdown: "1", visibility: "publish",
      allowComment: "1", allowPing: "1", allowFeed: "1", date: "", password: "",
    });
    expect(saved.status).toBe(302);
    expect(saved.headers.get("Location")).toContain("/admin/manage-posts.php");
    const home = await SELF.fetch(`${ORIGIN}/`, { headers: { Cookie: adminCookie } });
    const homeHtml = await home.text();
    expect(homeHtml).toContain("测试文章");
    expect(homeHtml).toContain("<strong>Hello</strong>");
  });

  it("accepts an approved comment", async () => {
    const postPage = await SELF.fetch(`${ORIGIN}/archives/1/`);
    const html = await postPage.text();
    const csrf = /name="_" value="([^"]+)"/.exec(html)?.[1] ?? /\?_=([A-Za-z0-9_-]+)/.exec(html)?.[1] ?? "";
    const seedCookie = cookieHeader(postPage);
    const comment = await post(`${ORIGIN}/archives/1/comment`, seedCookie, {
      _: csrf, author: "访客", mail: "guest@phase2.example.com", url: "", text: "很好的文章", parent: "0",
    });
    expect(comment.status).toBe(302);
    const detail = await SELF.fetch(`${ORIGIN}/archives/1/`);
    expect(await detail.text()).toContain("很好的文章");
  });
});
