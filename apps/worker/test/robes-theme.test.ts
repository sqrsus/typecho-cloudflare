import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { renderContent } from "../src/lib/markdown";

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

/** Anonymous GET that bypasses the shell Cache API (unknown cookie is ignored by the DO). */
async function getFresh(url: string): Promise<Response> {
  return SELF.fetch(url, { headers: { Cookie: "robes-test=1" }, redirect: "manual" });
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

async function createPost(adminCookie: string, fields: Record<string, string>): Promise<number> {
  const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
  const csrf = /name="_" value="([^"]+)"/.exec(await writePage.text())?.[1]!;
  const saved = await post(`${ORIGIN}/action/contents-post-edit?_=${encodeURIComponent(csrf)}`, adminCookie, {
    _: csrf,
    do: "publish",
    cid: "0",
    slug: "",
    markdown: "1",
    visibility: "publish",
    allowComment: "1",
    allowPing: "1",
    allowFeed: "1",
    date: "",
    password: "",
    ...fields,
  });
  expect(saved.status).toBe(302);
  const location = saved.headers.get("Location") ?? "";
  return Number.parseInt(/[?&]cid=(\d+)/.exec(location)?.[1] ?? "0", 10);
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
    const home = await getFresh(`${ORIGIN}/`);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("robes");
  });

  it("renders the Robes archive markup, keeps latest/comment sort tabs and caches public pages", async () => {
    const response = await get(`${ORIGIN}/`);
    const html = await response.text();
    expect(html).toContain('class="shell glass"');
    expect(html).toContain('class="topbar"');
    expect(html).toContain("orb orb-1");
    expect(html).toContain('id="sortTabs"');
    expect(html).toContain('data-sort="default"');
    expect(html).toContain('data-sort="comments"');
    expect(html).not.toContain('data-sort="views"');
    expect(html).not.toContain("热度排序");
    expect(html).toContain('id="hitokoto"');
    expect(html).toContain('class="post-card"');
    expect(html).toContain("data-comments=");
    expect(html).not.toContain("data-views=");
    expect(html).toContain('/usr/themes/robes/css/main.css');
    expect(html).toContain('/usr/themes/robes/js/main.v2.js');
    expect(html).toContain("var ROBES =");
    expect(html).toContain("Theme <a href=\"https://robes.xin/\"");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60, s-maxage=60");
  });

  it("exposes grouped Robes appearance options and persists layout fields", async () => {
    const page = await get(`${ORIGIN}/admin/options-theme.php`, adminCookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    for (const group of ["基本设置", "外观样式", "布局导航", "功能开关", "自定义"]) {
      expect(html).toContain(`>${group}</a>`);
    }
    for (const key of [
      "blogName", "logoImage", "postAvatar", "faviconUrl", "ogImage", "footerText", "icpText",
      "darkMode", "accentColor", "bgColor", "glassBlur", "glassOpacity", "borderRadius", "cardStyle",
      "topbarHeight", "sidebarWidth", "showSidebarCategories", "showSidebarTags", "enablePostNav",
      "enablePJAX", "enableLightbox", "enableHitokoto", "enableSortTabs", "enableTOC", "showImageCount", "stickyPostIds",
      "customCSS", "customJS",
    ]) {
      expect(html).toContain(`name="${key}"`);
    }
    expect(html).not.toContain('name="enableLinkCheck"');
    const csrf = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
    const saved = await post(`${ORIGIN}/action/options-theme?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf,
      blogName: "Robes 测试站",
      logoImage: "",
      postAvatar: "",
      faviconUrl: "",
      ogImage: "",
      footerText: "",
      icpText: "",
      darkMode: "auto",
      accentColor: "#6366F1",
      bgColor: "#E0E5EB",
      glassBlur: "16px",
      glassOpacity: "0.5",
      borderRadius: "medium",
      cardStyle: "social",
      topbarHeight: "standard",
      sidebarWidth: "260",
      showSidebarCategories: "1",
      showSidebarTags: "1",
      enablePostNav: "1",
      enablePJAX: "1",
      enableLightbox: "1",
      enableHitokoto: "1",
      enableSortTabs: "1",
      enableTOC: "1",
      showImageCount: "9",
      stickyPostIds: "",
      customCSS: "",
      customJS: "",
    });
    expect(saved.status).toBe(302);
    const home = await (await getFresh(`${ORIGIN}/`)).text();
    expect(home).toContain("--glass-blur:16px");
    expect(home).toContain("--sidebar-w:260px");
    expect(home).toContain("--accent:#6366F1");
    expect(home).toContain("Robes 测试站");
  });

  it("renders a single post without view counters and allows the like button", async () => {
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
    expect(html).not.toContain("阅读");
    expect(html).not.toContain("fa-regular fa-eye");
    expect(response.headers.getSetCookie().some((value) => value.startsWith("robes_views_"))).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60, s-maxage=60");

    const liked = await post(`${ORIGIN}/archives/1/`, "", { likeup: "1", action: "do" });
    expect(liked.status).toBe(200);
    const body = (await liked.json()) as { likes: number };
    expect(body.likes).toBeGreaterThanOrEqual(1);
    expect(liked.headers.getSetCookie().some((value) => value.startsWith("like_1="))).toBe(true);
    const refreshed = await (await getFresh(`${ORIGIN}/archives/1/`)).text();
    expect(refreshed).toContain(`<span class="like-count">${body.likes}</span>`);
  });

  it("renders Robes photo shortcodes in posts and leaves fenced code untouched", async () => {
    const cid = await createPost(adminCookie, {
      title: "图片排版测试",
      slug: "photo-shortcode",
      text: [
        "普通段落",
        "",
        "[photo-grid]https://img.test/a.jpg|javascript:alert(1)|/usr/uploads/b.png|https://img.test/c.jpg[/photo-grid]",
        "",
        "<div class=\"article-photo-single\">https://img.test/single.jpg</div>",
      ].join("\n"),
    });
    expect(cid).toBeGreaterThan(0);
    const html = await (await getFresh(`${ORIGIN}/archives/${cid}/`)).text();
    expect(html).toContain('<div class="photo-grid g3">');
    expect((html.match(/class="photo-item"/g) ?? []).length).toBe(3);
    expect(html).toContain('<div class="photo-single"><img src="https://img.test/single.jpg"');
    expect(html).not.toContain("javascript:alert(1)");
    expect(html).not.toContain("photo-grid]");

    const unit = renderContent(
      "```\n[photo-grid]https://img.test/a.jpg[/photo-grid]\n```\n\n[photo-grid]https://img.test/a.jpg[/photo-grid]",
      true,
    );
    expect(unit.rendered).toContain("[photo-grid]https://img.test/a.jpg[/photo-grid]");
    expect(unit.rendered).toContain('<div class="photo-grid g1">');
    expect(unit.rendered.match(/class="photo-grid/g)?.length).toBe(1);
  });

  it("recommends four posts on the Robes 404 page", async () => {
    await createPost(adminCookie, { title: "补充文章一", slug: "extra-one", text: "正文一" });
    await createPost(adminCookie, { title: "补充文章二", slug: "extra-two", text: "正文二 ![](https://img.test/cover.jpg)" });
    await createPost(adminCookie, { title: "补充文章三", slug: "extra-three", text: "正文三" });
    const response = await getFresh(`${ORIGIN}/archives/999999/`);
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain('class="error-page"');
    expect(html).toContain('class="error-code"');
    expect(html).toContain("页面走丢了");
    expect(html).toContain("随便看看");
    expect((html.match(/class="error-recommend-card"/g) ?? []).length).toBe(4);
  });

  it("removes the server-side friend-link probe endpoint", async () => {
    const response = await post(`${ORIGIN}/usr/themes/robes/api-link-check.php`, "", { "urls[]": "https://example.com" });
    expect(response.status).toBe(404);
  });

  it("does not break the bundled default themes after switching back", async () => {
    const page = await get(`${ORIGIN}/admin/themes.php`, adminCookie);
    const html = await page.text();
    const token = /change=default&amp;_=([^"]+)/.exec(html)?.[1];
    expect(token).toBeTruthy();
    const switched = await get(`${ORIGIN}/action/themes-edit?change=default&_=${encodeURIComponent(token!)}`, adminCookie);
    expect(switched.status).toBe(302);
    const home = await (await getFresh(`${ORIGIN}/`)).text();
    expect(home).toContain("欢迎使用 Typecho");
    expect(home).not.toContain('class="shell glass"');
  });
});
