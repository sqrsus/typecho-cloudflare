import { Hono } from "hono";
import type { Env } from "./env";
import { registerAuthRoutes } from "./routes/auth";
import { registerInstallRoutes } from "./routes/install";
import { registerOpsRoutes } from "./routes/ops";
import { registerPublicRoutes } from "./routes/public";
import { registerCommentRoutes } from "./routes/comments";
import { registerUploadRoutes } from "./routes/upload";
import { registerFeedRoutes } from "./routes/feed";
import { registerAdminRoutes, handleContentEdit, previewAction } from "./routes/admin";
import type { SiteContext } from "./site-context";
import { renderNotFound } from "./templates/admin-login";

/** Hono application that runs inside the SiteDO. */
export function createApp(site: SiteContext): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  registerInstallRoutes(app, site);
  registerAuthRoutes(app, site);
  registerPublicRoutes(app, site);
  registerCommentRoutes(app, site);
  registerUploadRoutes(app, site);
  registerFeedRoutes(app, site);
  registerAdminRoutes(app, site);
  app.post("/action/contents-post-edit", (c) => handleContentEdit(c, site, "post"));
  app.post("/action/contents-page-edit", (c) => handleContentEdit(c, site, "page"));
  app.post("/action/contents-preview", (c) => previewAction(c, site));
  registerOpsRoutes(app, site);

  app.notFound((c) => {
    c.header("Cache-Control", "no-store");
    return c.html(renderNotFound(), 404);
  });

  app.onError((error, c) => {
    console.error("SiteDO request failed", error);
    c.header("Cache-Control", "no-store");
    return c.html("<!DOCTYPE HTML><html><head><meta charset=\"UTF-8\"><title>500</title></head><body><h1>500 Internal Server Error</h1></body></html>", 500);
  });

  return app;
}
