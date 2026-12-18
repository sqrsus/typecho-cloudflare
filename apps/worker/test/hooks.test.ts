import { createHookRegistry } from "@typecho-cloudflare/ext";
import { describe, expect, it } from "vitest";

describe("HookRegistry", () => {
  it("applies filters in registration order and supports removal", async () => {
    const hooks = createHookRegistry();
    const removeFirst = hooks.addFilter("content.render.after", (html) => `${html} first`);
    hooks.addFilter("content.render.after", (html) => `${html} second`);

    expect(await hooks.applyFilters("content.render.after", "body")).toBe("body first second");
    removeFirst();
    expect(await hooks.applyFilters("content.render.after", "body")).toBe("body second");
  });

  it("awaits async actions and ignores no handlers", async () => {
    const hooks = createHookRegistry();
    const seen: string[] = [];
    hooks.addAction("admin.loginSucceeded", async ({ name }) => {
      await Promise.resolve();
      seen.push(name);
    });
    await hooks.doAction("admin.loginSucceeded", { uid: 1, name: "admin" });
    await hooks.doAction("content.deleted", { cid: 1 });
    expect(seen).toEqual(["admin"]);
  });
});
