// @vitest-environment node
// WO mend A3, 2026-11-28 (T3) — cost 2 after an unrelated clear (an older build's mute, taken and cleared): a later
// stale board value must never replace the person's newer address in the store.
import { LoroDoc, LoroMap } from "loro-crdt";
import { describe, expect, it } from "vitest";
import { cellOf, type Desktop, desktop, microtasks, PANE, peerImport } from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const NEWER = "https://mail.example.com/inbox?account=8";
const STALE = "https://mail.example.com/inbox?account=old-mac";

function peerWrites(d: Desktop, key: string, name: string, value: unknown): void {
  const doc = new LoroDoc();
  doc.import(d.session.store.exportSnapshot());
  const from = doc.oplogVersion();
  const entity = doc.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error(`no object ${key}`);
  entity.set(name, value);
  doc.commit();
  peerImport(d, doc.export({ mode: "update", from }));
  d.ce.step(1);
}

describe("cost 2 after an unrelated clear", () => {
  it("keeps the person's navigation over a stale board value", async () => {
    const b = desktop("b");
    const widget = b.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const key = b.keyOf(
      b.ce.ops.spawnWidget(PANE, {
        x: 40,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props: { url: SECRET },
        undoable: false,
      }),
    );
    await microtasks();
    b.start();
    await microtasks();
    b.settles.standAll();
    for (let i = 0; i < 6; i += 1) await microtasks();
    // the person navigates on the pane's own Mac
    await b.homes.keep(key, { url: NEWER });
    // an older build mutes it on the board: taken, then cleared
    peerWrites(b, key, "comp:vibefield.browser-pane:props", {
      ...cellOf(b, key, "props"),
      muted: true,
    });
    for (let i = 0; i < 8; i += 1) await microtasks();
    const afterMute = { ...b.store.entries.get(key)?.props };
    // a stale address arrives on the board (a diverged loser's put-back, an older build's late write)
    peerWrites(b, key, "comp:vibefield.browser-pane:page", { url: STALE, runAddress: "" });
    for (let i = 0; i < 8; i += 1) await microtasks();
    const out = {
      afterMute,
      kept: b.store.entries.get(key)?.props,
      board: cellOf(b, key, "page")["url"],
    };
    expect(out.kept?.["url"]).toBe(NEWER);
    b.dispose();
  });
});
