import type { HookRegistry } from "@typecho-cloudflare/ext";

/**
 * Extension hook registration bridge for the SiteDO.
 *
 * Plugins are out of scope, but core/ops code still needs a deterministic place
 * to register built-in hook listeners so the frozen HookRegistry contract has
 * real consumers (and contract tests can register test hooks the same way).
 * No dynamic loading, no persisted plugin state, no code generation.
 */

type Registration = (hooks: HookRegistry) => void;

const registrations: Registration[] = [];

export function registerHookListener(registration: Registration): void {
  registrations.push(registration);
}

export function applyHookListeners(hooks: HookRegistry): void {
  for (const registration of registrations) {
    try {
      registration(hooks);
    } catch (error) {
      console.error("Hook listener registration failed", error);
    }
  }
}
