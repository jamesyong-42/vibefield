import type { Entity } from "@vibecook/ice";
import { type TypingDocs, writable } from "@vibecook/ice/desk";

// WO mend A5, 2026-11-28 (X1) — THE DOCUMENT AS A KIND IS HANDED IT. ICE hands every kind's driver and DOM half the
// desk's `TypingDocs`, and its `current()` answers the session itself: typed as a `Pick` of four members, but at run time
// the whole object, with `applyRemote` (the import a peer's update takes) and a store that imports bytes straight in
// (`store.applyRemote`) and hands the whole document (`store.exportSnapshot`). So a plugin could import a forged update on
// this desktop, which the homes read as a peer's word (a late loss, and a drop of the only copy of an address).
//
// A kind is handed a PROJECTION instead: a fresh frozen object whose `current()` answers frozen plain objects of what a
// kind writes the board with, each member a closure over the raw one, never the raw one:
//  - `store`: `transaction` (its `tx` a frozen plain mutator of the same verbs), `keyOf`, `resolve`, `getComponent`; one
//    projection per store, so a kind that compares stores across calls sees the same one (*corrected WO mend A7,
//    2026-11-29:* one per store FOR EACH DOCS, so each answers for the docs that hands it out);
//  - `liveWriter`: `set`;
//  - `readOnly` (read at each ask) and `versionReport`;
//  - the docs' own doors: `extendCommits`, `undo`, `redo`, as the desk lends them.
// WO mend A7, 2026-11-29 (N1): on a document that is not writable (read-only, its version gate's verdict), every write
// door here refuses before anything is written, as ICE's own `ops` and `ctx.commit` do: `store.transaction` and
// `liveWriter.set` throw `NOT_WRITABLE`, `undo` and `redo` answer false, and a kind's commit extender is not asked.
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

/** WO mend A7, 2026-11-29 (N1): what every write door below says on a document that is not writable (read-only, its
 * version gate's verdict, or no longer the one open), as ICE's own `ops` and `ctx.commit` refuse there. */
export const NOT_WRITABLE = "the document is read-only: writes are disabled";

/** The one projection of `store` a kind is handed. WO mend A7, 2026-11-29 (N1): its `transaction` refuses, before
 * anything is written, unless `canWrite` (strata takes a commit on a read-only board: read-only is only ICE's word, and
 * nothing saves such a board, so a kind's commit there stood until a remount exported it as the board's). */
function storeOf(stores: WeakMap<object, Store>, store: Store, canWrite: () => boolean): Store {
  const had = stores.get(store);
  if (had !== undefined) return had;
  const made = Object.freeze({
    transaction: <R>(fn: (tx: Mutator) => R, opts?: Parameters<Store["transaction"]>[1]): R => {
      if (!canWrite()) throw new Error(NOT_WRITABLE);
      return store.transaction((tx) => fn(mutatorOf(tx)), opts);
    },
    keyOf: (e: Entity) => store.keyOf(e),
    resolve: (key: Parameters<Store["resolve"]>[0]) => store.resolve(key),
    getComponent: <S>(e: Entity, c: Parameters<Store["getComponent"]>[1]) =>
      store.getComponent(e, c) as S | undefined,
  }) as unknown as Store;
  stores.set(store, made);
  return made;
}

/** The session as a kind is handed it, made at each ask (its store the one projection). WO mend A7 (N1): its live writer
 * refuses as the store does. */
function sessionOf(
  stores: WeakMap<object, Store>,
  session: Session,
  canWrite: () => boolean,
): Session {
  const live = session.liveWriter;
  return Object.freeze({
    store: storeOf(stores, session.store, canWrite),
    liveWriter: Object.freeze({
      set: (e: Entity, c: never, v: never) => {
        if (!canWrite()) throw new Error(NOT_WRITABLE);
        live.set(e, c, v);
      },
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
  // WO mend A7 (N1): each write door below asks this first: the session open now, and ICE's writer's gate on it
  const writableNow = (session: Session): boolean => {
    const open = writable(docs);
    return open !== undefined && open.store === session.store;
  };
  const anyWritable = (): boolean => writable(docs) !== undefined;
  // WO mend A7 (2026-11-29): the store's projection is kept per docs, so each answers for the docs that hands it out
  // (one docs over a store hands one object for it, as a kind that compares stores across asks needs)
  const stores = new WeakMap<object, Store>();
  const made: TypingDocs = Object.freeze({
    current: () => {
      const session = docs.current();
      return session === undefined
        ? undefined
        : sessionOf(stores, session, () => writableNow(session));
    },
    // WO mend A7 (N1): a kind's word in a gesture's commit is asked only while the document is writable
    ...(extendCommits === undefined
      ? {}
      : {
          extendCommits: (extend: Parameters<typeof extendCommits>[0]) =>
            extendCommits.call(docs, (intent, tx) => {
              if (anyWritable()) extend(intent, tx);
            }),
        }),
    ...(undo === undefined ? {} : { undo: () => anyWritable() && undo.call(docs) }),
    ...(redo === undefined ? {} : { redo: () => anyWritable() && redo.call(docs) }),
  });
  projected.set(docs, made);
  return made;
}
