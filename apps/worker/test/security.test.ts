import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const ORIGIN = "https://security.example.com";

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

function firstMatch(html: string, pattern: RegExp): string {
  return pattern.exec(html)?.[1] ?? "";
}

let adminCookie = "";

beforeAll(async () => {
  const installPage = await get(`${ORIGIN}/install`);
  const token = firstMatch(await installPage.text(), /name="_" value="([^"]+)"/);
  const installed = await post(`${ORIGIN}/install`, cookieHeader(installPage), {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@security.example.com",
  });
  expect(installed.status).toBe(200);
  const loginPage = await get(`${ORIGIN}/admin/login.php`);
  const loginToken = firstMatch(await loginPage.text(), /action="\/action\/login\?_=([^"]+)"/);
  const login = await post(`${ORIGIN}/action/login?_=${encodeURIComponent(loginToken)}`, cookieHeader(loginPage), {
    name: "admin", password: "admin-password-123", referer: "/admin/",
  });
  expect(login.status).toBe(302);
  adminCookie = cookieHeader(login);
});

describe("security hardening regressions", () => {
  it("escapes stored XSS in comments across themes and feeds", async () => {
    const payload = `<script>alert("xss")</script><img src=x onerror=alert(1)>line&"quote'`;
    const single = await get(`${ORIGIN}/archives/1/`);
    const singleHtml = await single.text();
    const seed = cookieHeader(single);
    const token = firstMatch(singleHtml, /name="_" value="([^"]+)"/);
    const submitted = await post(`${ORIGIN}/archives/1/comment`, seed, {
      _: token, author: "xss-tester", mail: "xss@example.com", url: "", text: payload, parent: "0",
    });
    expect(submitted.status).toBe(302);

    const home = await get(`${ORIGIN}/`);
    const postCid = firstMatch(await home.text(), /\/archives\/(\d+)\//);

    // default theme
    const defaultHtml = await (await get(`${ORIGIN}/archives/${postCid}/`)).text();
    expect(defaultHtml).not.toContain("<script>alert");
    expect(defaultHtml).not.toContain("<img src=x");
    expect(defaultHtml).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(defaultHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");

    // comments feed escapes the stored HTML
    const feed = await get(`${ORIGIN}/feed/comments/`);
    const feedXml = await feed.text();
    expect(feedXml).not.toContain("<script>alert");
    expect(feedXml).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");

    // robes theme
    const themes = await (await get(`${ORIGIN}/admin/themes.php`, adminCookie)).text();
    const robesToken = firstMatch(themes, /change=robes&amp;_=([^"]+)/);
    expect(robesToken).not.toBe("");
    expect((await get(`${ORIGIN}/action/themes-edit?change=robes&_=${encodeURIComponent(robesToken)}`, adminCookie)).status).toBe(302);
    const robesHtml = await (await get(`${ORIGIN}/archives/${postCid}/`)).text();
    expect(robesHtml).not.toContain("<script>alert");
    expect(robesHtml).not.toContain("<img src=x");
    expect(robesHtml).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");

    // classic-22 theme
    const themes2 = await (await get(`${ORIGIN}/admin/themes.php`, adminCookie)).text();
    const classicToken = firstMatch(themes2, /change=classic-22&amp;_=([^"]+)/);
    expect(classicToken).not.toBe("");
    expect((await get(`${ORIGIN}/action/themes-edit?change=classic-22&_=${encodeURIComponent(classicToken)}`, adminCookie)).status).toBe(302);
    const classicHtml = await (await get(`${ORIGIN}/archives/${postCid}/`)).text();
    expect(classicHtml).not.toContain("<script>alert");
    expect(classicHtml).not.toContain("<img src=x");
    expect(classicHtml).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
  });

  it("requires CSRF and POST for the default category action", async () => {
    const formPage = await get(`${ORIGIN}/admin/category.php`, adminCookie);
    const csrf = firstMatch(await formPage.text(), /name="_" value="([^"]+)"/);
    const created = await post(`${ORIGIN}/action/metas-category-edit?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, do: "insert", name: "技术", slug: "tech", parent: "0", description: "",
    });
    expect(created.status).toBe(302);

    const manage = await (await get(`${ORIGIN}/admin/manage-categories.php`, adminCookie)).text();
    expect(manage).toContain('form="default-category-form"');
    const listToken = firstMatch(manage, /name="_" value="([^"]+)"/);

    // GET no longer works
    const viaGet = await get(`${ORIGIN}/action/metas-category-edit?do=default&mid=2&_=${encodeURIComponent(listToken)}`, adminCookie);
    expect(viaGet.status).toBe(404);

    // POST without CSRF token is rejected
    const noToken = await post(`${ORIGIN}/action/metas-category-edit?do=default&mid=2`, adminCookie, { do: "default", mid: "2" });
    expect(noToken.status).toBe(403);

    // valid POST switches the default category
    const valid = await post(`${ORIGIN}/action/metas-category-edit`, adminCookie, { _: listToken, do: "default", mid: "2" });
    expect(valid.status).toBe(302);
    const after = await (await get(`${ORIGIN}/admin/manage-categories.php`, adminCookie)).text();
    const row2 = /<tr id="mid-2"[\s\S]*?<\/tr>/.exec(after)?.[0] ?? "";
    expect(row2).toContain("默认");
    expect(row2).not.toContain('form="default-category-form"');
  });

  it("rejects SVG uploads while still accepting raster images", async () => {
    const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
    const csrf = firstMatch(await writePage.text(), /name="_" value="([^"]+)"/);

    const svgForm = new FormData();
    svgForm.set("_", csrf);
    svgForm.set("file", new File(["<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"], "evil.svg", { type: "image/svg+xml" }));
    const svgUpload = await SELF.fetch(`${ORIGIN}/action/upload`, {
      method: "POST",
      headers: { Cookie: adminCookie },
      body: svgForm,
    });
    expect(svgUpload.status).toBe(400);
    expect(await svgUpload.json()).toBe(false);

    const pngForm = new FormData();
    pngForm.set("_", csrf);
    pngForm.set("file", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "pixel.png", { type: "image/png" }));
    const pngUpload = await SELF.fetch(`${ORIGIN}/action/upload`, {
      method: "POST",
      headers: { Cookie: adminCookie },
      body: pngForm,
    });
    expect(pngUpload.status).toBe(200);
    const payload = (await pngUpload.json()) as [string, { cid: number; isImage: boolean }];
    expect(Array.isArray(payload)).toBe(true);
    expect(payload[1].isImage).toBe(true);
  });
});
