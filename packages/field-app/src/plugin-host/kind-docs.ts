import type { Entity } from "@vibecook/ice";
import type { TypingDocs } from "@vibecook/ice/desk";

// WO mend A5, 2026-11-28 (X1) — THE DOCUMENT AS A KIND IS HANDED IT. ICE hands every kind's driver and DOM half the
// desk's `TypingDocs`, and its `current()` answers the session itself: typed as a `Pick` of four members, but at run time
// the whole object, with `applyRemote` (the import a peer's update takes) and a store that imports bytes straight in
// (`store.applyRemote`) and hands the whole document (`store.exportSnapshot`). So a plugin could import a forged update on
// this desktop, which the homes read as a peer's word (a late loss, and a drop of the only copy of an address).
//
// A kind is handed a PROJECTION instead: a fresh frozen object whose `current()` answers frozen plain objects of what a
// kind writes the board with, each member a closure over the raw one, never the raw one:
//  - `store`: `transaction` (its `tx` a frozen plain mutator of the same verbs), `keyOf`, `resolve`, `getComponent`; one
//    projection per store, so a kind that compares stores across calls sees the same one;
//  - `liveWriter`: `set`;
//  - `readOnly` (read at each ask) and `versionReport`;
//  - the docs' own doors: `extendCommits`, `undo`, `redo`, as the desk lends them.
// No session object, no `applyRemote`, no route to the raw store or its Loro document. ICE's `guardedTransaction` and
// `setWidgetProps` ask a store for `transaction` alone, so they take the projection as they take the store.
// Not closed here: the world each kind is handed holds strata's durable binding in a field the types alone call private
// (`world.inbound`), and through it the raw store (petition WO-mendA-2). WO mend A6, 2026-11-28: the board's guard
// (homes/home-guard.ts) does not catch all of that route. A plugin that reaches world.inbound can still put an address on
// the board, or have it lost after 30 days, until strata makes its binding private.

type Session = NonNullable<ReturnType<TypingDocs["current"]>>;
type Store = Session["store"];
type Mutator = Parameters<Parameters<Store["transaction"]>[0]>[0];

/** A frozen plain mutator over `tx`: its verbs, each a closure, `edit`'s editor too. */
function mutatorOf(tx: Mutator): Mutator {
  const edit = (e: Entity) => {
    const inner = tx.edit(e);
    const editor: ReturnType<Mutator["edit"]> = Object.freeze({
      set: (c: never, v: never) => {
        inner.set(c, v);
        return editor;
      },
    });
    return editor;
  };
  return Object.freeze({
    spawn: (init?: never) => tx.spawn(init),
    destroy: (e: Entity) => tx.destroy(e),
    addComponent: (e: Entity, c: never, v: never) => tx.addComponent(e, c, v),
    removeComponent: (e: Entity, c: never) => tx.removeComponent(e, c),
    edit,
    addTag: (e: Entity, t: never) => tx.addTag(e, t),
    removeTag: (e: Entity, t: never) => tx.removeTag(e, t),
    setRelation: (e: Entity, r: never, target: Entity, place?: never) =>
      tx.setRelation(e, r, target, place),
    addRelation: (e: Entity, r: never, target: Entity) => tx.addRelation(e, r, target),
    moveRelation: (e: Entity, r: never, place: never) => tx.moveRelation(e, r, place),
    removeRelation: (e: Entity, r: never, target?: Entity) => tx.removeRelation(e, r, target),
    setResource: (res: never, v: never) => tx.setResource(res, v),
    removeResource: (res: never) => tx.removeResource(res),
  }) as Mutator;
}

const stores = new WeakMap<object, Store>();

/** The one projection of `store` a kind is handed. */
function storeOf(store: Store): Store {
  const had = stores.get(store);
  if (had !== undefined) return had;
  const made = Object.freeze({
    transaction: <R>(fn: (tx: Mutator) => R, opts?: Parameters<Store["transaction"]>[1]): R =>
      store.transaction((tx) => fn(mutatorOf(tx)), opts),
    keyOf: (e: Entity) => store.keyOf(e),
    resolve: (key: Parameters<Store["resolve"]>[0]) => store.resolve(key),
    getComponent: <S>(e: Entity, c: Parameters<Store["getComponent"]>[1]) =>
      store.getComponent(e, c) as S | undefined,
  }) as unknown as Store;
  stores.set(store, made);
  return made;
}

/** The session as a kind is handed it, made at each ask (its store the one projection). */
function sessionOf(session: Session): Session {
  const live = session.liveWriter;
  return Object.freeze({
    store: storeOf(session.store),
    liveWriter: Object.freeze({
      set: (e: Entity, c: never, v: never) => live.set(e, c, v),
    }),
    get readOnly() {
      return session.readOnly;
    },
    versionReport: () => session.versionReport(),
  }) as unknown as Session;
}

const projected = new WeakMap<object, TypingDocs>();

/** WO mend A5 (X1): `docs` as a kind's driver or DOM half is handed it (above): one projection per docs. */
export function kindDocsFor(docs: TypingDocs): TypingDocs {
  const had = projected.get(docs);
  if (had !== undefined) return had;
  const { extendCommits, undo, redo } = docs;
  const made: TypingDocs = Object.freeze({
    current: () => {
      const session = docs.current();
      return session === undefined ? undefined : sessionOf(session);
    },
    ...(extendCommits === undefined
      ? {}
      : {
          extendCommits: (extend: Parameters<typeof extendCommits>[0]) =>
            extendCommits.call(docs, extend),
        }),
    ...(undo === undefined ? {} : { undo: () => undo.call(docs) }),
    ...(redo === undefined ? {} : { redo: () => redo.call(docs) }),
  });
  projected.set(docs, made);
  return made;
}
