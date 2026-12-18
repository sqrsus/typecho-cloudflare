import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const RECOVERY_TOKEN = "test-recovery-token-0123456789abcdef";

async function postJson(path: string, authorization: string | null, body: unknown): Promise<Response> {
  return SELF.fetch(`https://ops.example.com${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("operations password reset", () => {
  it("requires the bearer token and resets the admin password, revoking sessions", async () => {
    const unauthenticated = await postJson("/__ops/reset-admin", null, { password: "new-password-123" });
    expect(unauthenticated.status).toBe(401);
    const wrongToken = await postJson("/__ops/reset-admin", "Bearer wrong-token-0123456789", {
      password: "new-password-123",
    });
    expect(wrongToken.status).toBe(401);

    const notInstalled = await postJson("/__ops/reset-admin", `Bearer ${RECOVERY_TOKEN}`, {
      password: "new-password-123",
    });
    expect(notInstalled.status).toBe(409);
    expect(await notInstalled.json()).toEqual({ ok: false, error: "not_installed" });

    // Install the site directly through the public flow.
    const origin = "https://ops.example.com";
    const installPage = await SELF.fetch(`${origin}/install`);
    const html = await installPage.text();
    const token = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
    const cookie = installPage.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const installed = await SELF.fetch(`${origin}/install`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
      body: new URLSearchParams({
        _: token,
        userUrl: origin,
        userName: "admin",
        userPassword: "original-password-123",
        userMail: "admin@example.com",
      }).toString(),
    });
    expect(installed.status).toBe(200);

    // Invalid new password is rejected.
    const invalid = await postJson("/__ops/reset-admin", `Bearer ${RECOVERY_TOKEN}`, {
      password: "short",
    });
    expect(invalid.status).toBe(422);

    const reset = await postJson("/__ops/reset-admin", `Bearer ${RECOVERY_TOKEN}`, {
      password: "new-password-123",
    });
    expect(reset.status).toBe(200);
    const body = (await reset.json()) as { ok: boolean; uid: number; sessionVersion: number };
    expect(body.ok).toBe(true);
    expect(body.uid).toBe(1);
    expect(body.sessionVersion).toBe(1);

    // Old password no longer works, new password does.
    const loginPage = await SELF.fetch(`${origin}/admin/login.php`);
    const loginHtml = await loginPage.text();
    const loginCookie = loginPage.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const loginToken = /action="\/action\/login\?_=([^"]+)"/.exec(loginHtml)?.[1]!;
    const action = `${origin}/action/login?_=${encodeURIComponent(loginToken)}`;

    const oldLogin = await SELF.fetch(action, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: loginCookie },
      body: new URLSearchParams({ name: "admin", password: "original-password-123" }).toString(),
      redirect: "manual",
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await SELF.fetch(action, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: loginCookie },
      body: new URLSearchParams({ name: "admin", password: "new-password-123" }).toString(),
      redirect: "manual",
    });
    expect(newLogin.status).toBe(302);
  });
});
