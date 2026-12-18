import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const ORIGIN = "https://robes.example.com";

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
  const token = /name="_" value="([^"]+)"/.exec(await installPage.text())?.[1]!;
  const cookie = cookieHeader(installPage);
  const installed = await post(`${ORIGIN}/install`, cookie, {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "robes-password-123", userMail: "admin@robes.example.com",
  });
  expect(installed.status).toBe(200);
  const loginPage = await SELF.fetch(`${ORIGIN}/admin/login.php`);
  const loginToken = /action="\/action\/login\?_=([^"]+)"/.exec(await loginPage.text())?.[1]!;
  const login = await post(`${ORIGIN}/action/login?_=${encodeURIComponent(loginToken)}`, cookieHeader(loginPage), {
    name: "admin", password: "robes-password-123", referer: "/admin/",
  });
  expect(login.status).toBe(302);
  return cookieHeader(login);
}

describe("Robes 1.1 theme port", () => {
  let adminCookie = "";

  beforeAll(async () => {
    adminCookie = await setup();
  });

  it("lists Robes among the bundled themes and can activate it", async () => {
    const page = await get(`${ORIGIN}/admin/themes.php`, adminCookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("theme-default");
    expect(html).toContain("theme-classic-22");
    expect(html).toContain("theme-robes");
    const token = /change=robes&amp;_=([^"]+)/.exec(html)?.[1];
    expect(token).toBeTruthy();
    const switched = await get(`${ORIGIN}/action/themes-edit?change=robes&_=${encodeURIComponent(token!)}`, adminCookie);
    expect(switched.status).toBe(302);
    const home = await get(`${ORIGIN}/`);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("robes");
  });

  it("renders the Robes archive markup and references its static assets", async () => {
    const html = await (await get(`${ORIGIN}/`)).text();
    expect(html).toContain('class="shell glass"');
    expect(html).toContain('class="topbar"');
    expect(html).toContain("orb orb-1");
    expect(html).toContain('id="sortTabs"');
    expect(html).toContain('id="hitokoto"');
    expect(html).toContain('class="post-card"');
    expect(html).toContain('/usr/themes/robes/css/main.css');
    expect(html).toContain('/usr/themes/robes/js/main.v2.js');
    expect(html).toContain("var ROBES =");
    expect(html).toContain("Theme <a href=\"https://robes.xin/\"");
  });

  it("exposes the Robes-specific appearance options", async () => {
    const page = await get(`${ORIGIN}/admin/options-theme.php`, adminCookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    for (const key of ["blogName", "logoImage", "accentColor", "cardStyle", "stickyPostIds", "enablePJAX", "enableTOC", "customCSS"]) {
      expect(html).toContain(`name="${key}"`);
    }
  });

  it("renders a single post with the like button and comments", async () => {
    const response = await get(`${ORIGIN}/archives/1/`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('class="article');
    expect(html).toContain('id="articleContent"');
    expect(html).toContain('id="likeBtn"');
    expect(html).toContain('data-liked="0"');
    expect(html).toContain('class="like-count"');
    expect(html).toContain('id="comments"');
    expect(html).toContain('id="comment-form"');
    expect(response.headers.getSetCookie().some((value) => value.startsWith("robes_views_"))).toBe(true);
  });

  it("handles the Robes like endpoint", async () => {
    const response = await post(`${ORIGIN}/archives/1/`, "", { likeup: "1", action: "do" });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { likes: number };
    expect(body.likes).toBeGreaterThanOrEqual(1);
    expect(response.headers.getSetCookie().some((value) => value.startsWith("like_1="))).toBe(true);
  });

  it("renders the Robes 404 page", async () => {
    const response = await get(`${ORIGIN}/archives/999999/`);
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain('class="error-page"');
    expect(html).toContain('class="error-code"');
    expect(html).toContain("页面走丢了");
  });

  it("does not break the bundled default themes after switching back", async () => {
    const page = await get(`${ORIGIN}/admin/themes.php`, adminCookie);
    const html = await page.text();
    const token = /change=default&amp;_=([^"]+)/.exec(html)?.[1];
    expect(token).toBeTruthy();
    const switched = await get(`${ORIGIN}/action/themes-edit?change=default&_=${encodeURIComponent(token!)}`, adminCookie);
    expect(switched.status).toBe(302);
    const home = await (await get(`${ORIGIN}/`)).text();
    expect(home).toContain("欢迎使用 Typecho");
    expect(home).not.toContain('class="shell glass"');
  });
});
