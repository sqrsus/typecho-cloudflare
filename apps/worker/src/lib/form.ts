import type { Context } from "hono";

/**
 * Parse a urlencoded/multipart form into all string values keyed by field name.
 * Repeated fields such as `category[]` keep every value in order.
 */
export async function readFormValues(c: Context): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  try {
    const form = await c.req.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") {
        const list = result[key] ?? [];
        list.push(value);
        result[key] = list;
      }
    }
  } catch {
    // Malformed or non-form request bodies behave like an empty form.
  }
  return result;
}

/** Reads a urlencoded/multipart form and keeps only string fields (last value wins). */
export async function readForm(c: Context): Promise<Record<string, string>> {
  const values = await readFormValues(c);
  const result: Record<string, string> = {};
  for (const [key, list] of Object.entries(values)) {
    if (list.length > 0) {
      result[key] = list[list.length - 1]!;
    }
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
