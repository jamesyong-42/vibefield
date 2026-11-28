import type { KindHost } from "@vibecook/ice/desk";
import {
  DESK_HOMES,
  type DeskHomes,
  type ServiceKey,
  serviceKey,
} from "@vibefield/plugin-sdk/desk";

// WO mend B (2026-11-28; the panel's E2) — WHERE OBJECTS LIVE, LENT TO ONE KIND AT A TIME. ICE lends a desk's services to
// every kind alike (`KindHost.use`), so the one `DESK_HOMES` the desk lent let any plugin's kind read another's staying
// props (a pane's address, its run) and rewrite them. The desk now lends no `DESK_HOMES` at all. It lends, under a key of
// the host's own, a HANDLE that means nothing without this module, and each kind the host builds (build-widget.ts) is
// handed a host whose `use(DESK_HOMES)` answers that kind's own view (`HostHomes.forKind`, homes/home-service.ts): its own
// objects' staying props, the names it declares, never a run's custody. A plugin that asks for the host's key by name
// gets the handle, an empty object; one that asks for `DESK_HOMES` from its DOM half gets nothing.
//  - A desk that lends no handle (a still, the kind harness, a playground) lends what it lends under `DESK_HOMES` itself:
//    the kind asks that, as before.

/** What the desk lends under the host's own key: opaque, frozen, meaningful only to this module. */
export interface HomesHandle {
  readonly __homes?: never;
}

/** The host's own key for the handle: its namespace holds an underscore, which no plugin id may. */
export const HOST_HOMES: ServiceKey<HomesHandle> = serviceKey<HomesHandle>("vibefield_host.homes");

const views = new WeakMap<HomesHandle, (type: string) => DeskHomes>();

/** A handle that hands each kind `forKind(type)`, its own view of where objects live. */
export function homesHandle(forKind: (type: string) => DeskHomes): HomesHandle {
  const handle: HomesHandle = Object.freeze({});
  views.set(handle, forKind);
  return handle;
}

/**
 * `host` as the kind `type` is handed it: every service as the desk lends it, but `DESK_HOMES`, which is that kind's own
 * view (looked up once, through the desk's handle), and the host's own key, which no kind is answered.
 */
export function kindHostFor(host: KindHost, type: string): KindHost {
  let resolved = false;
  let view: DeskHomes | undefined;
  const use = <T>(key: ServiceKey<T>): T | undefined => {
    if (key.name === HOST_HOMES.name) return undefined;
    if (key.name !== DESK_HOMES.name) return host.use?.(key);
    if (!resolved) {
      resolved = true;
      const handle = host.use?.(HOST_HOMES);
      const forKind = handle === undefined ? undefined : views.get(handle);
      view = forKind === undefined ? host.use?.(DESK_HOMES) : forKind(type);
    }
    return view as T | undefined;
  };
  return new Proxy(host, {
    get: (target, name) => (name === "use" ? use : Reflect.get(target, name, target)),
  });
}
