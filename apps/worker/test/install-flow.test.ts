import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://flow1.example.com";

function cookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((value) => value.split(";")[0]).join("; ");
}

function extractCsrf(html: string): string {
  const match = /name="_" value="([^"]+)"/.exec(html);
  if (!match) throw new Error("CSRF token not found in install page");
  return match[1]!;
}

async function postForm(url: string, cookie: string, fields: Record<string, string>): Promise<Response> {
  return SELF.fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
  });
}

async function getLoginAction(origin: string): Promise<{ action: string; cookie: string }> {
  const loginPage = await SELF.fetch(`${origin}/admin/login.php`);
  expect(loginPage.status).toBe(200);
  const loginHtml = await loginPage.text();
  const loginCookie = cookieHeader(loginPage);
  const loginToken = /action="\/action\/login\?_=([^"]+)"/.exec(loginHtml)?.[1];
  expect(loginToken).toBeTruthy();
  return {
    action: `${origin}/action/login?_=${encodeURIComponent(loginToken!)}`,
    cookie: loginCookie,
  };
}

describe("fresh install, admin login and home page", () => {
  it("validates install input, locks after success, and serves the logged-in flow", async () => {
    // Not installed yet: home redirects to /install.
    const preHome = await SELF.fetch(`${ORIGIN}/`, { redirect: "manual" });
    expect(preHome.status).toBe(302);
    expect(preHome.headers.get("Location")).toBe("/install");

    const installPage = await SELF.fetch(`${ORIGIN}/install`);
    expect(installPage.status).toBe(200);
    const installHtml = await installPage.text();
    const csrfToken = extractCsrf(installHtml);
    const seedCookie = cookieHeader(installPage);
    expect(seedCookie).toContain("__typecho_csrf_seed=");
    expect(installHtml).toContain("创建您的管理员帐号");

    // Missing CSRF token is refused.
    const noCsrf = await postForm(`${ORIGIN}/install`, seedCookie, {
      userUrl: ORIGIN,
      userName: "admin",
      userPassword: "admin-password-123",
      userMail: "admin@example.com",
    });
    expect(noCsrf.status).toBe(403);

    // Invalid fields re-render with 422 and do not install.
    const invalid = await postForm(`${ORIGIN}/install`, seedCookie, {
      _: csrfToken,
      userUrl: "not-a-url",
      userName: "",
      userPassword: "short",
      userMail: "bad-mail",
    });
    expect(invalid.status).toBe(422);
    expect(await invalid.text()).toContain("请填写站点根地址");

    const success = await postForm(`${ORIGIN}/install`, seedCookie, {
      _: csrfToken,
      userUrl: ORIGIN,
      userName: "admin",
      userPassword: "admin-password-123",
      userMail: "admin@example.com",
    });
    expect(success.status).toBe(200);
    const successHtml = await success.text();
    expect(successHtml).toContain("安装成功");
    expect(successHtml).toContain("admin");

    // One-time lock: /install now returns 404 and a second POST changes nothing.
    const locked = await SELF.fetch(`${ORIGIN}/install`);
    expect(locked.status).toBe(404);
    const secondInstall = await postForm(`${ORIGIN}/install`, seedCookie, {
      _: csrfToken,
      userUrl: ORIGIN,
      userName: "other",
      userPassword: "other-password-123",
      userMail: "other@example.com",
    });
    expect(secondInstall.status).toBe(404);

    // Public home page uses the default theme and lists the initial post.
    const home = await SELF.fetch(`${ORIGIN}/`);
    expect(home.status).toBe(200);
    expect(home.headers.get("Cache-Control")).toContain("public");
    expect(home.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const homeHtml = await home.text();
    expect(homeHtml).toContain("欢迎使用 Typecho");
    expect(homeHtml).toContain("关于");
    expect(homeHtml).toContain("默认分类");

    const { action, cookie: loginCookie } = await getLoginAction(ORIGIN);

    // Wrong password fails with a generic 401.
    const badLogin = await postForm(action, loginCookie, { name: "admin", password: "wrong-password" });
    expect(badLogin.status).toBe(401);
    expect(await badLogin.text()).toContain("用户名或密码无效");

    // Correct password (via email alias) redirects to /admin/ and sets signed cookies.
    const goodLogin = await postForm(action, loginCookie, {
      name: "admin@example.com",
      password: "admin-password-123",
      referer: "/admin/",
    });
    expect(goodLogin.status).toBe(302);
    expect(goodLogin.headers.get("Location")).toBe("/admin/");
    const sessionCookies = cookieHeader(goodLogin);
    expect(sessionCookies).toContain("__typecho_uid=1");
    expect(sessionCookies).toContain("__typecho_authCode=");
    for (const cookie of goodLogin.headers.getSetCookie().filter((c) => c.includes("__typecho_authCode"))) {
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Lax");
    }

    // Authenticated admin dashboard.
    const dashboard = await SELF.fetch(`${ORIGIN}/admin/`, {
      headers: { Cookie: sessionCookies },
      redirect: "manual",
    });
    expect(dashboard.status).toBe(200);
    expect(dashboard.headers.get("Cache-Control")).toBe("no-store");
    expect(await dashboard.text()).toContain("控制面板");

    // Authenticated home page is private, uncached and shows the admin link.
    const privateHome = await SELF.fetch(`${ORIGIN}/`, {
      headers: { Cookie: sessionCookies },
    });
    expect(privateHome.status).toBe(200);
    expect(privateHome.headers.get("Cache-Control")).toContain("no-store");
    expect(await privateHome.text()).toContain("进入后台");

    // Tampered session cookie is rejected and redirects to login.
    const tampered = await SELF.fetch(`${ORIGIN}/admin/`, {
      headers: { Cookie: `__typecho_uid=1; __typecho_authCode=${"x".repeat(40)}` },
      redirect: "manual",
    });
    expect(tampered.status).toBe(302);
    expect(tampered.headers.get("Location")).toContain("/admin/login.php");

    // Logout bumps session version and clears cookies.
    const logout = await SELF.fetch(`${ORIGIN}/admin/logout.php`, {
      headers: { Cookie: sessionCookies },
      redirect: "manual",
    });
    expect(logout.status).toBe(302);
    expect(logout.headers.getSetCookie().some((c) => c.includes("__typecho_authCode=;"))).toBe(true);

    // The old session cookie no longer works after logout.
    const afterLogout = await SELF.fetch(`${ORIGIN}/admin/`, {
      headers: { Cookie: sessionCookies },
      redirect: "manual",
    });
    expect(afterLogout.status).toBe(302);
    expect(afterLogout.headers.get("Location")).toContain("/admin/login.php");
  });

  it("rejects open redirects in the login referer", async () => {
    const { action, cookie } = await getLoginAction(ORIGIN);
    const login = await postForm(action, cookie, {
      name: "admin",
      password: "admin-password-123",
      referer: "https://evil.example/phish",
    });
    expect(login.status).toBe(302);
    expect(login.headers.get("Location")).toBe("/admin/");
  });

  it("throttles repeated failed logins before checking the correct password", async () => {
    const { action, cookie } = await getLoginAction(ORIGIN);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await postForm(action, cookie, { name: "admin", password: "nope-nope" });
      expect(failed.status).toBe(401);
    }

    const throttled = await postForm(action, cookie, {
      name: "admin",
      password: "admin-password-123",
    });
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("Retry-After")).toBeTruthy();
  });
});
