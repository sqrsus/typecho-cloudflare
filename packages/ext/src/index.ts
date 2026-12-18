/**
 * Reserved extension points. Plugins are explicitly out of scope for the
 * Cloudflare port: there is no plugin loader, admin UI or persisted plugin
 * state. Core code calls these no-op registries at the documented hook sites
 * so future extensions do not require rewriting call sites.
 */

export interface ContentSnapshot {
  cid?: number;
  title: string;
  slug: string;
  text: string;
  type: "post" | "page";
  status: string;
  authorId: number;
}

export interface CommentSnapshot {
  coid?: number;
  cid: number;
  author: string;
  mail: string;
  url: string;
  text: string;
  parent: number;
  status: string;
}

export interface RenderEvent {
  route: string;
  html: string;
}

export interface AdminMenuItem {
  id: string;
  label: string;
  href: string;
}

export interface FilterEvents {
  "content.save.before": ContentSnapshot;
  "content.render.before": string;
  "content.render.after": string;
  "comment.submit.before": CommentSnapshot;
  "query.filter": { name: string; value: unknown };
  "theme.header": string;
  "theme.footer": string;
  "render.before": RenderEvent;
  "render.after": string;
  "admin.menu": AdminMenuItem[];
  "upload.path": string;
}

export interface ActionEvents {
  "content.saved": ContentSnapshot;
  "content.deleted": { cid: number };
  "comment.submitted": CommentSnapshot;
  "comment.statusChanged": { coid: number; status: string };
  "admin.loginSucceeded": { uid: number; name: string };
  "admin.loginFailed": { name: string; ip: string };
}

export type FilterHandler<K extends keyof FilterEvents> = (
  value: FilterEvents[K],
) => FilterEvents[K] | Promise<FilterEvents[K]>;

export type ActionHandler<K extends keyof ActionEvents> = (
  payload: ActionEvents[K],
) => void | Promise<void>;

type AnyFilterHandler = (value: never) => unknown;
type AnyActionHandler = (payload: never) => void | Promise<void>;

export class HookRegistry {
  private readonly filters = new Map<keyof FilterEvents, Set<AnyFilterHandler>>();
  private readonly actions = new Map<keyof ActionEvents, Set<AnyActionHandler>>();

  addFilter<K extends keyof FilterEvents>(name: K, handler: FilterHandler<K>): () => void {
    const set = this.filters.get(name) ?? new Set<AnyFilterHandler>();
    const stored = handler as unknown as AnyFilterHandler;
    set.add(stored);
    this.filters.set(name, set);
    return () => set.delete(stored);
  }

  async applyFilters<K extends keyof FilterEvents>(name: K, value: FilterEvents[K]): Promise<FilterEvents[K]> {
    let current = value;
    for (const handler of this.filters.get(name) ?? []) {
      const apply = handler as unknown as FilterHandler<K>;
      current = await apply(current);
    }
    return current;
  }

  addAction<K extends keyof ActionEvents>(name: K, handler: ActionHandler<K>): () => void {
    const set = this.actions.get(name) ?? new Set<AnyActionHandler>();
    const stored = handler as unknown as AnyActionHandler;
    set.add(stored);
    this.actions.set(name, set);
    return () => set.delete(stored);
  }

  async doAction<K extends keyof ActionEvents>(name: K, payload: ActionEvents[K]): Promise<void> {
    for (const handler of this.actions.get(name) ?? []) {
      const run = handler as unknown as ActionHandler<K>;
      await run(payload);
    }
  }
}

export function createHookRegistry(): HookRegistry {
  return new HookRegistry();
}
