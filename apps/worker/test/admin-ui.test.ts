import { SELF, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const ORIGIN = "https://admin-ui.example.com";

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

async function createContent(kind: "post" | "page", cookie: string, csrf: string, fields: Record<string, string>): Promise<number> {
  const result = await post(`${ORIGIN}/action/contents-${kind}-edit?_=${encodeURIComponent(csrf)}`, cookie, {
    _: csrf,
    do: "publish",
    cid: "0",
    markdown: "1",
    visibility: "publish",
    allowComment: "1",
    allowPing: "1",
    allowFeed: "1",
    date: "",
    password: "",
    ...fields,
  });
  expect(result.status).toBe(302);
  const location = result.headers.get("Location") ?? "";
  return Number.parseInt(firstMatch(location, /[?&]cid=(\d+)/), 10);
}

beforeAll(async () => {
  const installPage = await get(`${ORIGIN}/install`);
  const html = await installPage.text();
  const token = firstMatch(html, /name="_" value="([^"]+)"/);
  const installed = await post(`${ORIGIN}/install`, cookieHeader(installPage), {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@admin-ui.example.com",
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

describe("admin operation UI and writing enhancements", () => {
  it("renders status tabs and bulk marking on the post list", async () => {
    const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
    const csrf = firstMatch(await writePage.text(), /name="_" value="([^"]+)"/);
    const cid = await createContent("post", adminCookie, csrf, { title: "批量操作测试", slug: "bulk-post", text: "内容" });
    expect(cid).toBeGreaterThan(0);

    const list = await get(`${ORIGIN}/admin/manage-posts.php`, adminCookie);
    const listHtml = await list.text();
    expect(listHtml).toContain("标记为已发布");
    expect(listHtml).toContain("标记为隐藏");
    expect(listHtml).toContain("check-all");

    const marked = await post(`${ORIGIN}/action/contents-post-edit?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, do: "mark", status: "hidden", "cid[]": String(cid),
    });
    expect(marked.status).toBe(302);

    const hidden = await get(`${ORIGIN}/admin/manage-posts.php?status=hidden`, adminCookie);
    expect(await hidden.text()).toContain("批量操作测试");

    const home = await get(`${ORIGIN}/`);
    expect(await home.text()).not.toContain("批量操作测试");
  });

  it("moderates a comment from the list and renders the edit page", async () => {
    const home = await get(`${ORIGIN}/`);
    const postCid = firstMatch(await home.text(), /\/archives\/(\d+)\//);
    const single = await get(`${ORIGIN}/archives/${postCid}/`);
    const singleCookies = cookieHeader(single);
    const commentToken = firstMatch(await single.text(), /name="_" value="([^"]+)"/);
    const submitted = await post(`${ORIGIN}/archives/${postCid}/comment`, `${singleCookies}; ${adminCookie}`, {
      _: commentToken, author: "访客甲", mail: "guest@example.com", url: "", text: "需要审核的评论", parent: "0",
    });
    expect(submitted.status).toBe(302);

    const list = await get(`${ORIGIN}/admin/manage-comments.php`, adminCookie);
    const listHtml = await list.text();
    const coid = firstMatch(listHtml, /manage-comments\.php\?coid=(\d+)/);
    expect(coid).not.toBe("");

    const edit = await get(`${ORIGIN}/admin/manage-comments.php?coid=${coid}`, adminCookie);
    const editHtml = await edit.text();
    expect(editHtml).toContain("回复该评论");
    expect(editHtml).toContain("需要审核的评论");

    const spam = await post(`${ORIGIN}/action/comments-edit`, adminCookie, {
      _: firstMatch(editHtml, /name="_" value="([^"]+)"/), do: "spam", "coid[]": coid,
    });
    expect(spam.status).toBe(302);
    expect(await (await get(`${ORIGIN}/archives/${postCid}/`)).text()).not.toContain("需要审核的评论");

    const approved = await post(`${ORIGIN}/action/comments-edit`, adminCookie, {
      _: firstMatch(editHtml, /name="_" value="([^"]+)"/), do: "approved", "coid[]": coid,
    });
    expect(approved.status).toBe(302);
    expect(await (await get(`${ORIGIN}/archives/${postCid}/`)).text()).toContain("需要审核的评论");
  });

  it("renders a server-side preview without saving", async () => {
    const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
    const csrf = firstMatch(await writePage.text(), /name="_" value="([^"]+)"/);
    const preview = await post(`${ORIGIN}/action/contents-preview?_=${encodeURIComponent(csrf)}`, adminCookie, {
      _: csrf, title: "预览标题", text: "**加粗**内容", markdown: "1",
    });
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Cache-Control")).toContain("no-store");
    const html = await preview.text();
    expect(html).toContain("预览标题");
    expect(html).toContain("<strong>加粗</strong>");
  });

  it("stores custom fields and page parent/order", async () => {
    const pageWrite = await get(`${ORIGIN}/admin/write-page.php`, adminCookie);
    const csrf = firstMatch(await pageWrite.text(), /name="_" value="([^"]+)"/);
    const parentCid = await createContent("page", adminCookie, csrf, { title: "父页面", slug: "parent-page", text: "父" });
    const childCid = await createContent("page", adminCookie, csrf, {
      title: "子页面", slug: "child-page", text: "子", parent: String(parentCid), order: "7",
      "fields[str:demo]": "自定义值",
    });
    expect(parentCid).toBeGreaterThan(0);
    expect(childCid).toBeGreaterThan(0);

    const edit = await get(`${ORIGIN}/admin/write-page.php?cid=${childCid}`, adminCookie);
    const html = await edit.text();
    expect(html).toContain('name="fields[str:demo]"');
    expect(html).toContain("自定义值");
    expect(html).toContain(`value="${parentCid}" selected`);
    expect(html).toContain('value="7"');
  });

  it("deletes an attachment and its R2 object", async () => {
    const writePage = await get(`${ORIGIN}/admin/write-post.php`, adminCookie);
    const csrf = firstMatch(await writePage.text(), /name="_" value="([^"]+)"/);
    const form = new FormData();
    form.set("_", csrf);
    form.set("file", new File(["hello media"], "note.txt", { type: "text/plain" }));
    const uploaded = await SELF.fetch(`${ORIGIN}/action/upload`, {
      method: "POST",
      headers: { Cookie: adminCookie },
      body: form,
    });
    expect(uploaded.status).toBe(200);
    const payload = (await uploaded.json()) as [string, { cid: number; url: string }];
    const cid = payload[1].cid;
    const key = new URL(payload[0]).pathname.replace(/^\//, "");
    const media = (env as unknown as { MEDIA: R2Bucket }).MEDIA;
    expect(cid).toBeGreaterThan(0);
    expect(await media.head(key)).not.toBeNull();

    const list = await get(`${ORIGIN}/admin/manage-medias.php`, adminCookie);
    const listToken = firstMatch(await list.text(), /name="_" value="([^"]+)"/);
    const removed = await post(`${ORIGIN}/action/contents-attachment-edit`, adminCookie, {
      _: listToken, do: "delete", cid: String(cid),
    });
    expect(removed.status).toBe(302);
    expect(await media.head(key)).toBeNull();

    const after = await get(`${ORIGIN}/admin/manage-medias.php`, adminCookie);
    expect(await after.text()).not.toContain("note.txt");
  });
});
