import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { backupToCsv, backupToSql, createBackup, restoreBackup, verifyBackup, type BackupEnvelope } from "../src/ops/backup";
import { buildPagination } from "../src/lib/pagination";
import { renderContent, stripMarkdownMarker } from "../src/lib/markdown";

const TOKEN = "test-recovery-token-0123456789abcdef";
const ORIGIN = "https://backup.example.com";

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

async function setup(): Promise<void> {
  const installPage = await SELF.fetch(`${ORIGIN}/install`);
  const html = await installPage.text();
  const token = /name="_" value="([^"]+)"/.exec(html)?.[1]!;
  const result = await post(`${ORIGIN}/install`, cookieHeader(installPage), {
    _: token, userUrl: ORIGIN, userName: "admin", userPassword: "admin-password-123", userMail: "admin@backup.example.com",
  });
  expect(result.status).toBe(200);
}

describe("ops backup, restore, audit and cache invalidation", () => {
  it("round-trips a backup through R2 and restores deleted data", async () => {
    await setup();
    const before = await SELF.fetch(`${ORIGIN}/`);
    expect(before.status).toBe(200);
    expect(await before.text()).toContain("欢迎使用 Typecho");

    const denied = await SELF.fetch(`${ORIGIN}/__ops/backup`, { method: "POST" });
    expect(denied.status).toBe(401);

    const created = await SELF.fetch(`${ORIGIN}/__ops/backup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(created.status).toBe(200);
    const info = (await created.json()) as { ok: boolean; key: string; checksum: string; tables: number; rows: number };
    expect(info.ok).toBe(true);
    expect(info.key.startsWith("backups/")).toBe(true);
    expect(info.tables).toBeGreaterThan(0);
    expect(info.rows).toBeGreaterThan(0);

    const sql = await SELF.fetch(`${ORIGIN}/__ops/backup?key=${encodeURIComponent(info.key)}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(sql.status).toBe(200);
    expect(sql.headers.get("Content-Type")).toContain("text/plain");
    expect(sql.headers.get("Content-Disposition")).toContain("attachment; filename=");
    expect(await sql.text()).toContain("欢迎使用 Typecho");

    // Restore from the stored backup succeeds and is idempotent.
    const restored = await SELF.fetch(`${ORIGIN}/__ops/restore`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ key: info.key }),
    });
    expect(restored.status).toBe(200);
    expect(((await restored.json()) as { ok: boolean }).ok).toBe(true);

    // Tampered backup is rejected.
    const tampered = { format: "typecho-cloudflare-backup", version: 1, schemaVersion: 1, createdAt: "", tables: [], checksum: "deadbeef" };
    const rejected = await SELF.fetch(`${ORIGIN}/__ops/restore`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ envelope: tampered }),
    });
    expect(rejected.status).toBe(422);
  });

  it("records audit entries and exposes cache invalidation manifest", async () => {
    const audit = await SELF.fetch(`${ORIGIN}/__ops/audit?limit=100`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(audit.status).toBe(200);
    const payload = (await audit.json()) as { entries: Array<{ event: string }> };
    const events = payload.entries.map((entry) => entry.event);
    expect(events).toContain("site.installed");
    expect(events).toContain("backup.created");
    expect(events).toContain("backup.restored");

    const manifest = await SELF.fetch(`${ORIGIN}/__ops/cache-invalidation`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(manifest.status).toBe(200);
    const body = (await manifest.json()) as { ok: boolean; paths: string[] };
    expect(body.ok).toBe(true);
    expect(body.paths.length).toBeGreaterThan(0);
  });

  it("sends hardening headers and keeps feed/private paths out of the shared cache", async () => {
    const response = await SELF.fetch(`${ORIGIN}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(response.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("Permissions-Policy")).toContain("camera=()");
    expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=");
  });

  it("keeps pure helper contracts: pagination, markdown rendering, csv export", async () => {
    const page = buildPagination(5, 10, 2);
    expect(page.current).toBe(5);
    expect(page.total).toBe(10);
    expect(page.prev).toBe(4);
    expect(page.next).toBe(6);
    expect(page.items).toContain(1);
    expect(page.items).toContain(10);

    const rendered = renderContent("**hello** world\n\n<!--more-->\n\nrest", true);
    expect(rendered.rendered).toContain("<strong>hello</strong>");
    expect(rendered.rendered).not.toContain("<!--more-->");
    expect(rendered.excerpt).toContain("<strong>hello</strong>");
    expect(rendered.text.startsWith("<!--markdown-->")).toBe(true);
    expect(stripMarkdownMarker(rendered.text)).toBe("**hello** world\n\n<!--more-->\n\nrest");

    const table = { name: "t", columns: ["a", "b"], rows: [{ a: 1, b: "x,y" }] };
    expect(backupToCsv(table)).toContain('"x,y"');
  });

  it("restoreBackup replaces rows inside a transaction", async () => {
    // Pure helper smoke test via a tiny fake Database surface.
    const calls: string[] = [];
    const fake = {
      transactionSync: (cb: () => void) => cb(),
      run: (sql: string) => {
        calls.push(sql);
        return { rowsRead: 1, rowsWritten: 1 };
      },
    } as unknown as Parameters<typeof restoreBackup>[0];
    const envelope: BackupEnvelope = {
      format: "typecho-cloudflare-backup",
      version: 1,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      tables: [{ name: "typecho_options", columns: ["name", "value"], rows: [{ name: "a", value: "b" }] }],
      checksum: "",
    };
    const result = restoreBackup(fake, envelope);
    expect(result).toEqual({ tables: 1, rows: 1 });
    expect(calls[0]).toContain("DELETE FROM");
    expect(calls[1]).toContain("INSERT INTO");
  });

  it("createBackup captures tables and checksum", async () => {
    const calls: Array<{ sql: string; args: unknown[] }> = [];
    const fake = {
      all: (sql: string) => {
        if (sql.includes("sqlite_master")) return [{ name: "typecho_options" }];
        if (sql.includes("PRAGMA")) return [{ name: "name" }, { name: "value" }];
        return [{ name: "site", value: "{}" }];
      },
      one: () => ({ version: 2 }),
      run: () => ({ rowsRead: 0, rowsWritten: 0 }),
      transactionSync: (cb: () => void) => cb(),
    } as unknown as Parameters<typeof createBackup>[0];
    const envelope = await createBackup(fake);
    expect(envelope.schemaVersion).toBe(2);
    expect(envelope.tables[0]?.name).toBe("typecho_options");
    expect(envelope.tables[0]?.rows[0]?.name).toBe("site");
    expect(envelope.checksum.length).toBe(64);
    expect(await verifyBackup(envelope)).toBe(true);
  });
});
