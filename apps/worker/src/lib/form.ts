import type { Context } from "hono";

/** Reads a urlencoded/multipart form and keeps only string fields. */
export async function readForm(c: Context): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  try {
    const form = await c.req.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") {
        result[key] = value;
      }
    }
  } catch {
    // Malformed or non-form request bodies behave like an empty form.
  }
  return result;
}

export function getClientIp(c: Context): string {
  const header = c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "";
  const first = header.split(",")[0]?.trim() ?? "";
  return first.length > 0 && first.length <= 64 ? first : "unknown";
}

export function trimTo(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
