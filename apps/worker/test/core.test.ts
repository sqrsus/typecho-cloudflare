import {
  createCsrfToken,
  createRandomToken,
  createSessionToken,
  escapeHtml,
  escapeJsonForScript,
  hashPassword,
  parsePasswordIterations,
  stripHtml,
  verifyCsrfToken,
  verifyPassword,
  verifySessionToken,
} from "@typecho-cloudflare/core";
import { describe, expect, it } from "vitest";

describe("password hashing", () => {
  it("hashes and verifies with PBKDF2-HMAC-SHA256 and encodes iterations", async () => {
    const hash = await hashPassword("correct horse battery staple", { iterations: 1000 });
    expect(hash.startsWith("pbkdf2_sha256$1000$")).toBe(true);
    expect(parsePasswordIterations(hash)).toBe(1000);
    const ok = await verifyPassword("correct horse battery staple", hash, { iterations: 100000 });
    expect(ok.valid).toBe(true);
    expect(ok.needsRehash).toBe(true);

    const sameTarget = await verifyPassword("correct horse battery staple", hash, { iterations: 1000 });
    expect(sameTarget.valid).toBe(true);
    expect(sameTarget.needsRehash).toBe(false);
  });

  it("rejects a wrong password and unsupported legacy formats", async () => {
    const hash = await hashPassword("secret-password", { iterations: 1000 });
    const wrong = await verifyPassword("wrong-password", hash, { iterations: 1000 });
    expect(wrong.valid).toBe(false);
    expect(wrong.needsRehash).toBe(false);

    for (const legacy of [
      "$P$B1234567890abcdef",
      "$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234",
      "5f4dcc3b5aa765d61d8327deb882cf99",
    ]) {
      const result = await verifyPassword("password", legacy, { iterations: 1000 });
      expect(result.valid).toBe(false);
    }
  });

  it("rejects out-of-range iteration counts and tampered hashes", async () => {
    await expect(hashPassword("password", { iterations: 10 })).rejects.toThrow(RangeError);
    await expect(hashPassword("password", { iterations: 100001 })).rejects.toThrow(RangeError);
    const hash = await hashPassword("password", { iterations: 1000 });
    const tampered = hash.slice(0, -2) + (hash.endsWith("AA") ? "BB" : "AA");
    expect((await verifyPassword("password", tampered, { iterations: 1000 })).valid).toBe(false);
  });
});

describe("signed session and CSRF tokens", () => {
  const secret = "unit-test-secret-0123456789abcdef";

  it("creates and verifies a session token bound to the secret and expiry", async () => {
    const now = 1_700_000_000;
    const token = await createSessionToken(secret, { uid: 1, v: 2, iat: now, exp: now + 3600 });
    const payload = await verifySessionToken(secret, token, now + 10);
    expect(payload).toEqual({ uid: 1, v: 2, iat: now, exp: now + 3600 });
    expect(await verifySessionToken(secret, token, now + 3601)).toBeNull();
    expect(await verifySessionToken("another-secret-0123456789abcdef", token, now)).toBeNull();
    expect(await verifySessionToken(secret, `${token}x`, now)).toBeNull();
  });

  it("creates and verifies CSRF tokens bound to a seed", async () => {
    const token = await createCsrfToken(secret, "seed:abc");
    expect(await verifyCsrfToken(secret, "seed:abc", token)).toBe(true);
    expect(await verifyCsrfToken(secret, "seed:xyz", token)).toBe(false);
    expect(await verifyCsrfToken(secret, "seed:abc", "")).toBe(false);
  });

  it("generates random URL-safe tokens", () => {
    const a = createRandomToken(24);
    const b = createRandomToken(24);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe("HTML helpers", () => {
  it("escapes HTML-sensitive characters", () => {
    expect(escapeHtml(`<script>alert("x&y'")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&amp;y&#039;&quot;)&lt;/script&gt;",
    );
  });

  it("escapes JSON for inline script interpolation", () => {
    const escaped = escapeJsonForScript({ title: "</script><script>alert(1)</script>&" });
    expect(escaped).not.toContain("</script>");
    expect(escaped).not.toContain("<");
    expect(JSON.parse(escaped)).toEqual({ title: "</script><script>alert(1)</script>&" });
  });

  it("strips tags for comment excerpts", () => {
    expect(stripHtml("<p>Hello <b>world</b></p>")).toBe("Hello world");
  });
});
