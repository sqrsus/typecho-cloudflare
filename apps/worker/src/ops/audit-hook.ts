import { recordAudit } from "../db/database";
import { registerHookListener } from "./loader";

/** Built-in no-op-safe listeners: they only record operational audit entries. */
export function registerBuiltinHooks(): void {
  registerHookListener((hooks) => {
    hooks.addAction("content.saved", ({ cid, title }) => {
      // Audit entries are attached by the SiteDO when a db is available via the
      // site context; this listener is intentionally side-effect free here and
      // exists as the frozen contract example for future extensions.
      void cid;
      void title;
    });
    hooks.addAction("admin.loginSucceeded", ({ name }) => {
      void name;
    });
  });
}
