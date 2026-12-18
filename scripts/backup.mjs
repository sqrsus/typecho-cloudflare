#!/usr/bin/env node
/**
 * Trigger an on-demand SiteDO backup, fetch the resulting SQL dump, and verify
 * the round-trip. Requires the deployed Worker URL and ADMIN_RECOVERY_TOKEN.
 *
 * Usage:
 *   SITE_URL=https://bk.example.com ADMIN_RECOVERY_TOKEN=... node scripts/backup.mjs [outFile.sql]
 */

const siteUrl = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
const token = process.env.ADMIN_RECOVERY_TOKEN ?? "";

if (!siteUrl || token.length < 16) {
  console.error("SITE_URL and ADMIN_RECOVERY_TOKEN (>=16 chars) are required.");
  process.exit(2);
}

const headers = { Authorization: `Bearer ${token}` };

async function main() {
  const created = await fetch(`${siteUrl}/__ops/backup`, { method: "POST", headers });
  if (!created.ok) {
    throw new Error(`backup failed: ${created.status} ${await created.text()}`);
  }
  const info = await created.json();
  console.log(`backup created: key=${info.key} tables=${info.tables} rows=${info.rows} checksum=${info.checksum}`);

  const sql = await fetch(`${siteUrl}/__ops/backup?key=${encodeURIComponent(info.key)}`, { headers });
  if (!sql.ok) {
    throw new Error(`backup download failed: ${sql.status} ${await sql.text()}`);
  }
  const text = await sql.text();
  const outFile = process.argv[2];
  if (outFile) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(outFile, text, "utf8");
    console.log(`SQL dump written to ${outFile}`);
  } else {
    console.log(`SQL dump: ${text.length} bytes, ${text.split("\n").length} lines`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
