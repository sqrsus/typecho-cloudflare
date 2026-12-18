import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const ORIGIN = "https://phase3.example.com";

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

async function setup(): Promise<string> {
  const installPage = await SELF.fetch(`${ORIGIN}/install`);
  const html = await installPage.text();
  const token = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
  const cookie = cookieHeader(installPage);
  const result = await post(`${ORIGIN}/install`, cookie, {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@phase3.example.com",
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

describe("phase 3/4 theme and admin pages", () => {
  let adminCookie = "";

  beforeAll(async () => {
    adminCookie = await setup();
  });

  it("lists both bundled themes and switches to classic-22", async () => {
    const page = await get(`${ORIGIN}/admin/themes.php`, adminCookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("theme-default");
    expect(html).toContain("theme-classic-22");
    const token = /change=classic-22&amp;_=([^"]+)/.exec(html)?.[1];
    expect(token).toBeTruthy();
    const switched = await get(`${ORIGIN}/action/themes-edit?change=classic-22&_=${encodeURIComponent(token!)}`, adminCookie);
    expect(switched.status).toBe(302);
    const home = await get(`${ORIGIN}/`);
    const homeHtml = await home.text();
    expect(homeHtml).toContain("classic-22");
    expect(homeHtml).toContain("欢迎使用 Typecho");
  });

  it("creates and uses categories and tags", async () => {
    const formPage = await get(`${ORIGIN}/admin/category.php`, adminCookie);
    const formHtml = await formPage.text();
    const csrf = /name="_" value="([^"]+)"/.exec(formHtml)?.[1]!;
    expect(formHtml).toContain("分类名称");
    const created = await post(`${ORIGIN}/action/metas-category-edit?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, do: "insert", name: "技术", slug: "tech", parent: "0", description: "技术文章",
    });
    expect(created.status).toBe(302);

    const tagPage = await get(`${ORIGIN}/admin/manage-tags.php`, adminCookie);
    const tagHtml = await tagPage.text();
    const tagCsrf = /name="_" value="([^"]+)"/.exec(tagHtml)?.[1]!;
    expect(tagHtml).toContain("标签名称");
    const tagCreated = await post(`${ORIGIN}/action/metas-tag-edit?_=${encodeURIComponent(tagCsrf)}`, adminCookie, {
      _: tagCsrf, do: "insert", name: "Typecho", slug: "typecho",
    });
    expect(tagCreated.status).toBe(302);
    const tagsHtml = await (await get(`${ORIGIN}/admin/manage-tags.php`, adminCookie)).text();
    expect(tagsHtml).toContain("Typecho");
  });

  it("updates the profile and password", async () => {
    const page = await get(`${ORIGIN}/admin/profile.php`, adminCookie);
    const html = await page.text();
    expect(html).toContain("个人资料");
    const csrf = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
    const updated = await post(`${ORIGIN}/action/users-profile?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, do: "profile", mail: "admin@phase3.example.com", screenName: "站长", url: "https://phase3.example.com",
    });
    expect(updated.status).toBe(302);
    const after = await (await get(`${ORIGIN}/admin/profile.php`, adminCookie)).text();
    expect(after).toContain("站长");
    const password = await post(`${ORIGIN}/action/users-profile?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, do: "password", password: "new-password-456", confirm: "new-password-456",
    });
    expect(password.status).toBe(302);
    adminCookie = cookieHeader(password);
  });

  it("moderates comments and edits options", async () => {
    const postPage = await get(`${ORIGIN}/archives/1/`);
    const postHtml = await postPage.text();
    const seed = cookieHeader(postPage);
    const csrf = /name="_" value="([^"]+)"/.exec(postHtml)?.[1]!;
    const comment = await post(`${ORIGIN}/archives/1/comment`, seed, {
      _: csrf, author: "路人", mail: "passer@phase3.example.com", url: "", text: "待审评论", parent: "0",
    });
    expect(comment.status).toBe(302);

    const general = await get(`${ORIGIN}/admin/options-general.php`, adminCookie);
    const generalHtml = await general.text();
    const generalCsrf = /name="_" value="([^"]+)"/.exec(generalHtml)?.[1]!;
    expect(generalHtml).toContain("站点名称");
    const saved = await post(`${ORIGIN}/action/options-general?_=${encodeURIComponent(generalCsrf)}`, adminCookie, {
      _: generalCsrf, title: "新站点标题", siteUrl: ORIGIN, description: "新描述", keywords: "k1,k2", timezone: "28800", "attachmentTypes[]": "@image@",
    });
    expect(saved.status).toBe(302);
    expect(await (await get(`${ORIGIN}/`, adminCookie)).text()).toContain("新站点标题");
  });

  it("renders placeholder admin pages with the admin menu", async () => {
    for (const file of ["plugins.php", "backup.php", "theme-editor.php", "manage-users.php"]) {
      const page = await get(`${ORIGIN}/admin/${file}`, adminCookie);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("typecho-head-nav");
    }
  });
});
