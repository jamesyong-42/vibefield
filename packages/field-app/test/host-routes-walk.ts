// WO mend B3, U1 again (2026-11-28) — the walk a host's routes are proven by, shared by the rows that walk a kind's
// hosts (desk-kind-host-routes) and the document it is handed (desk-kind-docs-routes, WO mend A5, 2026-11-28). WO mend
// A5: what a probe that is a CATCHER is handed by the function it is given to (a transaction's mutator, a hook's
// argument) is walked too, as that function's answer is.

/** Each catcher's hand: what the walked code handed a catcher, drained after each call. */
const caught: unknown[][] = [];

/** A probe the walked code may call back: what it is handed is walked. */
export function catcher(): (...args: unknown[]) => undefined {
  return (...args: unknown[]) => {
    caught.push(args);
    return undefined;
  };
}

const realm = new Set<unknown>([
  Object.prototype,
  Function.prototype,
  Array.prototype,
  Promise.prototype,
  Map.prototype,
  Set.prototype,
  Error.prototype,
  Object.getPrototypeOf(async () => {}),
]);
const native = (fn: () => unknown): boolean =>
  /\{\s*\[native code\]\s*\}\s*$/.test(Function.prototype.toString.call(fn)) &&
  !fn.name.startsWith("bound ");

/** Every path from `root` to anything in `raw`: its own keys and descriptors (getters read), its prototype chain, a Map's
 * or a Set's entries, and what each function answers to each probe, up to three calls deep (a promise awaited). A
 * realm's own prototypes are not walked, and a native function is never called but a bound one, whose `this` can be. */
export async function routesTo(
  root: object,
  raw: ReadonlySet<unknown>,
  probes: readonly (readonly unknown[])[],
): Promise<string[]> {
  const found: string[] = [];
  const seen = new Set<unknown>();
  const queue: { value: unknown; path: string; calls: number }[] = [
    { value: root, path: "host", calls: 0 },
  ];
  for (let steps = 0; queue.length > 0 && steps < 20_000; steps += 1) {
    const next = queue.shift();
    if (next === undefined) break;
    const { value, path, calls } = next;
    if ((typeof value !== "object" && typeof value !== "function") || value === null) continue;
    if (raw.has(value)) {
      found.push(path);
      continue;
    }
    if (seen.has(value) || realm.has(value)) continue;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const at = `${path}.${String(key)}`;
      const d = Reflect.getOwnPropertyDescriptor(value, key);
      if (d === undefined) continue;
      if ("value" in d) queue.push({ value: d.value, path: at, calls });
      if (d.get !== undefined) {
        queue.push({ value: d.get, path: `${at}<get>`, calls });
        try {
          queue.push({ value: d.get.call(value), path: `${at}<read>`, calls });
        } catch {}
      }
      if (d.set !== undefined) queue.push({ value: d.set, path: `${at}<set>`, calls });
    }
    queue.push({ value: Object.getPrototypeOf(value), path: `${path}<proto>`, calls });
    if (value instanceof Map)
      for (const [k, v] of value) {
        queue.push({ value: k, path: `${path}<key>`, calls });
        queue.push({ value: v, path: `${path}<entry>`, calls });
      }
    if (value instanceof Set)
      for (const v of value) queue.push({ value: v, path: `${path}<entry>`, calls });
    if (typeof value === "function" && calls < 3 && !native(value as () => unknown))
      for (const [i, args] of probes.entries()) {
        let out: unknown;
        try {
          out = Reflect.apply(value as (...a: unknown[]) => unknown, undefined, args);
          if (typeof (out as PromiseLike<unknown> | undefined)?.then === "function")
            out = await Promise.race([
              out,
              new Promise((settle) => setTimeout(() => settle(undefined), 20)),
            ]);
        } catch {
          out = undefined;
        }
        for (const [j, handed] of caught.splice(0).entries())
          queue.push({ value: handed, path: `${path}(probe ${i})<handed ${j}>`, calls: calls + 1 });
        queue.push({ value: out, path: `${path}(probe ${i})`, calls: calls + 1 });
      }
  }
  return found;
}
