// ITS LAST ANSWER (WO mend C4's rule, 2026-11-30; one helper since BP-S5a's replay). The desk draws a removed object
// through the fade of its delete: its kind's record runs each frame of the fade, and its `forget` comes when the fade
// ends. The document keys a removed object no longer, so nothing that is asked by its durable key (where it lives, the
// badge it wears, the browser profile it opens in) can be asked for it. A read through this gives the answer it last
// gave while the object was keyed, whatever that was, until the object is forgotten: a removed pane fades as it was.
// It remembers the ANSWER, never the key: a host asked by a removed object's old key has nothing to say of it (the
// homes hold no state for it), so the old key is not kept to ask again.
import type { Entity } from "@vibefield/plugin-sdk/desk";

export interface LastAnswer<T> {
  /**
   * `ask(key)` where the document keys `e` now, and the answer is remembered. Where it does not: the answer last given
   * for `e`, or `otherwise` for an entity that was never keyed (a tray's specimen, an object the document has not named
   * yet) or that was forgotten since.
   */
  of(e: Entity, ask: (key: string) => T, otherwise: T): T;
  /** Whether an answer is remembered for `e`: the document keyed it at a read through this, and it was not forgotten
   * since. With no key now, that is a REMOVED object (WO mend C6: nothing of it is written). */
  had(e: Entity): boolean;
  /** Nothing is remembered of `e`: an object an undo brings back is asked afresh. */
  forget(e: Entity): void;
  /** Nothing is remembered at all. */
  clear(): void;
}

/** A memory of the last answer by entity, keyed through the host's `keyOf` (none lent: no entity is ever keyed). */
export function lastAnswer<T>(
  keyOf: ((e: Entity) => string | undefined) | undefined,
): LastAnswer<T> {
  const was = new Map<Entity, { readonly answer: T }>();
  return {
    of(e, ask, otherwise) {
      const key = keyOf?.(e);
      if (key === undefined) {
        const had = was.get(e);
        return had === undefined ? otherwise : had.answer;
      }
      const answer = ask(key);
      was.set(e, { answer });
      return answer;
    },
    had: (e) => was.has(e),
    forget(e) {
      was.delete(e);
    },
    clear() {
      was.clear();
    },
  };
}
