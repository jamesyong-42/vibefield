import {
  ObjectsHomeGetResult,
  type ObjectsHomeSetParams,
  ObjectsHomeSetResult,
  ObjectsHomeSnapshot,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";

// WO-3 (2026-11-27) — the window's side of the per-Mac store: fieldd's three `objects.home.*` doors, which answer this
// desktop's own windows alone. Each answer is read as the contract says (the tolerant reader): one that does not parse
// is refused here, never handed on as a value.

export interface HomeDoor {
  /** One object's kept props, and the desktop this fieldd is. */
  get(docId: string, key: string): Promise<ObjectsHomeGetResult>;
  /** A patch (null takes a prop out), the move's mark, or a drop. */
  set(params: ObjectsHomeSetParams): Promise<ObjectsHomeSetResult>;
  /** A board's kept entries and the desktop this fieldd is: the snapshot first, then each change, whole. */
  subscribe(
    docId: string,
    onFrame: (frame: ObjectsHomeSnapshot) => void,
    onEnded?: (error: unknown) => void,
  ): Promise<() => void>;
}

type DoorClient = Pick<FielddClient, "request" | "subscribe">;

const read = <T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
  method: string,
): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${method} answered what its contract does not say`);
  return parsed.data;
};

export function homeDoorOver(client: DoorClient): HomeDoor {
  return {
    get: async (docId, key) =>
      read(
        ObjectsHomeGetResult,
        await client.request("objects.home.get", { docId, key }),
        "objects.home.get",
      ),
    set: async (params) =>
      read(
        ObjectsHomeSetResult,
        await client.request("objects.home.set", params),
        "objects.home.set",
      ),
    subscribe: async (docId, onFrame, onEnded) => {
      // whole frames: one that arrives before the snapshot is answered must not be overwritten by it
      let ready = false;
      const early: unknown[] = [];
      const take = (payload: unknown): void => {
        const frame = ObjectsHomeSnapshot.safeParse(payload);
        if (frame.success) onFrame(frame.data);
      };
      const subscription = await client.subscribe(
        "objects.home.subscribe",
        { docId },
        (payload, kind) => {
          if (kind === "snapshot") return;
          if (ready) take(payload);
          else early.push(payload);
        },
        onEnded === undefined ? undefined : { onEnded },
      );
      take(subscription.snapshot);
      ready = true;
      for (const payload of early) take(payload);
      return () => subscription.unsubscribe();
    },
  };
}
