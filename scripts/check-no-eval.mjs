#!/usr/bin/env node
// Cloudflare Workers forbids runtime code generation (eval / new Function).
// Fail early if production source or shipped admin/theme JavaScript contains it.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const roots = [
  "apps/worker/src",
  "apps/worker/public",
  "packages/core/src",
  "packages/ext/src",
];

const banned = /\b(?:eval\s*\(|new\s+Function\s*\(|Function\s*\()/;
const allowedExtensions = new Set([".ts", ".js", ".mjs", ".cjs"]);
const failures = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full);
    else if (allowedExtensions.has(extname(full))) scan(full);
  }
}

function scan(file) {
  const source = readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (banned.test(line)) {
      failures.push(`${relative(process.cwd(), file)}:${index + 1}: ${line.trim().slice(0, 140)}`);
    }
  });
}

for (const root of roots) walk(root);

if (failures.length > 0) {
  console.error("Dynamic code generation is not allowed in Workers bundles:\n" + failures.join("\n"));
  process.exit(1);
}

console.log("no-eval check passed");
