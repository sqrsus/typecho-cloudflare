import type { Env } from "./env";
import { SITE_OBJECT_NAME } from "./site-context";

export { SiteDO } from "./site-do";

function isPrivatePath(pathname: string): boolean {
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/install") ||
    pathname.startsWith("/action/") ||
    pathname.startsWith("/__ops/") ||
    pathname.startsWith("/feed") ||
    /\/comment($|\/)/.test(pathname) ||
    /\/comment-page-\d+/.test(pathname)
  );
}

function isCacheableResponse(response: Response): boolean {
  if (response.status !== 200) return false;
  if (response.headers.has("Set-Cookie")) return false;
  const cacheControl = response.headers.get("Cache-Control") ?? "";
  if (/no-store|private/i.test(cacheControl)) return false;
  return /public|s-maxage=/i.test(cacheControl);
}

function withSecurityHeaders(response: Response, request: Request): Response {
  const secured = new Response(response.body, response);
  secured.headers.set("X-Content-Type-Options", "nosniff");
  secured.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  secured.headers.set("X-Frame-Options", "SAMEORIGIN");
  secured.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (new URL(request.url).protocol === "https:") {
    secured.headers.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  return secured;
}

/**
 * Thin Worker shell:
 *  - Workers Static Assets serve matching files before this code runs.
 *  - Public anonymous GETs are answered from the Cache API when possible.
 *  - Misses (and all private/dynamic requests) are forwarded to the single
 *    SiteDO, which owns routing, SSR, auth and SQLite.
 *  - Workers Cache is intentionally NOT enabled in wrangler.jsonc.
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) {
      return new Response("Server configuration error: SESSION_SECRET is not configured", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const url = new URL(request.url);
    const method = request.method;
    // Any cookie-bearing request bypasses the shared cache (admin, commenter or
    // remembered form state). POST/HEAD/etc. are never served from cache.
    const cacheEligible =
      method === "GET" && !request.headers.has("Cookie") && !isPrivatePath(url.pathname);

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });

    if (cacheEligible) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const stub = env.SITE.get(env.SITE.idFromName(SITE_OBJECT_NAME));
    let response: Response;
    try {
      response = await stub.fetch(request);
    } catch (error) {
      console.error("SiteDO fetch failed", error);
      return new Response("Bad Gateway", {
        status: 502,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    response = withSecurityHeaders(response, request);

    if (cacheEligible && isCacheableResponse(response)) {
      ctx.waitUntil(
        cache.put(cacheKey, response.clone()).catch((error) => {
          console.error("Cache API put failed", error);
        }),
      );
    }

    return response;
  },
} satisfies ExportedHandler<Env>;
