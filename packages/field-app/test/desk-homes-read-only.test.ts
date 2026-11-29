// @vitest-environment node
// WO mend A7, 2026-11-29 (N1) — A FORGE ON A READ-ONLY BOARD NEVER REACHES THE REMOUNT. A board ICE opens read-only (a
// pack this build lacks) is never saved, but a remount that makes it writable (the pack learned, the missing plugin
// turned on) exports it as it stands, and the new board's guard learns what it holds as the host's word. A kind's commit
// of the host's cells there used to stand: the guard saw it and would not put it back on a read-only board. Now:
//  - the door refuses: the store a kind is handed commits nothing on a read-only board (kind-docs.ts);
//  - and the guard puts back on a read-only board too, so a forge some other route left there is gone before an export.
// Rows ro-board and ro-loss, and the put-back row.
import { type Entity, guardedTransaction } from "@vibecook/ice";
import type { TypingDocs } from "@vibecook/ice/desk";
import { afterEach, describe, expect, it } from "vitest";
import { HomeCell, MoveMarkCell } from "../src/field/desk/homes/home-cell";
import { guardCells } from "../src/field/desk/homes/home-guard";
import { createFieldEngine } from "../src/field-engine";
import { kindDocsFor, NOT_WRITABLE } from "../src/plugin-host/kind-docs";
import { cellOf, type Desktop, desktop, link, microtasks, PANE } from "./desk-homes-fixture";
import { bothKinds } from "./desk-kinds-bundled";

const SECRET = "https://mail.example.com/inbox?account=7";

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

/** a claimed and moved a legacy pane (its address in a's store, off the board); its forged home and mark */
async function setup() {
  const a = desktop("a");
  opened.push(a);
  const widget = a.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const key = a.keyOf(
    a.ce.ops.spawnWidget(PANE, {
      x: 40,
      y: 40,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: SECRET },
      undoable: false,
    }),
  );
  await microtasks();
  const alone = link([a]);
  a.start();
  await alone.settleDown();
  a.settles.standAll();
  for (let i = 0; i < 6; i += 1) await microtasks();
  await alone.settleDown();
  if (a.store.entries.get(key)?.moved !== true) throw new Error("not moved");
  a.ce.world.sync();
  const e = a.entity(key) as Entity;
  const mark = { ...(a.ce.world.get(e, MoveMarkCell.component) as Record<string, unknown>) };
  const forgedHome = { device: "local-z", at: "2026-11-29T00:00:00.000Z", how: "claimed" };
  const forgedMark = { ...mark, device: "local-z", how: "moved" };
  return { a, key, forgedHome, forgedMark };
}

/** a's board opened again read-only by the window (its guard at load), `forge` run on it, then the remount that makes it
 * writable: the board exported as it stands, opened by a later window of a's desktop */
async function readOnlyThenRemount(
  a: Desktop,
  key: string,
  forge: (ro: { ce: ReturnType<typeof createFieldEngine>; e: Entity }) => void,
) {
  const saved = a.session.exportEnvelope(Date.UTC(2026, 10, 29));
  const store = a.store;
  a.dispose();
  opened.splice(opened.indexOf(a), 1);
  const ce = createFieldEngine(bothKinds());
  const res = ce.docs.open(saved, { onGate: () => "readOnly" } as never);
  if (!res.ok) throw new Error("the board would not open");
  const session = res.session;
  ce.step(1);
  const guard = guardCells(ce, session);
  ce.world.sync();
  const e = session.store.resolve(key as never) as Entity;
  forge({ ce, e });
  for (let i = 0; i < 6; i += 1) await microtasks();
  ce.world.sync();
  const standing = (session.store.getComponent(e, HomeCell.component) as { device?: string })
    ?.device;
  const forged = guard.forged(key);
  const bytes = session.exportEnvelope(Date.UTC(2026, 10, 29, 1));
  ce.dispose();
  const later = desktop("a", bytes, { store });
  opened.push(later);
  later.start();
  for (let i = 0; i < 6; i += 1) await microtasks();
  later.settles.standAll();
  for (let i = 0; i < 10; i += 1) await microtasks();
  const entry = store.entries.get(key);
  return {
    readOnly: session.readOnly,
    standing,
    forged,
    home: later.homeOf(key)?.device,
    lost: later.lost.includes(key),
    kept: entry?.props["url"] ?? null,
    gone: entry?.gone === true,
    board: cellOf(later, key, "page")["url"],
  };
}

const HELD = {
  readOnly: true,
  standing: "local-a",
  forged: false,
  home: "local-a",
  lost: false,
  kept: SECRET,
  gone: false,
};

describe("a forge on a read-only board never reaches the remount (WO mend A7, N1)", () => {
  for (const what of ["board", "loss"] as const)
    it(`ro-${what}: a kind's commit through the docs it is handed is refused, and the remount finds the board as it was`, async () => {
      const { a, key, forgedHome, forgedMark } = await setup();
      let refusal = "";
      const out = await readOnlyThenRemount(a, key, ({ ce, e }) => {
        try {
          kindDocsFor(ce.docs as unknown as TypingDocs)
            .current()
            ?.store.transaction((tx) => {
              tx.edit(e).set(HomeCell.component as never, forgedHome as never);
              if (what === "loss")
                tx.edit(e).set(MoveMarkCell.component as never, forgedMark as never);
            });
        } catch (cause) {
          refusal = cause instanceof Error ? cause.message : String(cause);
        }
      });
      expect(refusal).toBe(NOT_WRITABLE);
      expect(out).toMatchObject(HELD);
      expect(out.board).not.toBe(SECRET);
    });

  it("a forge some other route left on a read-only board is put back before any export carries it", async () => {
    const { a, key, forgedHome, forgedMark } = await setup();
    const out = await readOnlyThenRemount(a, key, ({ ce, e }) => {
      // a local commit straight on the board's store (no door of the host's): the guard sees it
      const session = ce.docs.current();
      if (session === undefined) throw new Error("no session");
      guardedTransaction(
        session.store,
        ce.world,
        (tx) => {
          tx.edit(e).set(HomeCell.component as never, forgedHome as never);
          tx.edit(e).set(MoveMarkCell.component as never, forgedMark as never);
        },
        { undoable: false },
      );
    });
    expect(out).toMatchObject(HELD);
    expect(out.board).not.toBe(SECRET);
  });
});
