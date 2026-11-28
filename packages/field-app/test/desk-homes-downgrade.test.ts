// @vitest-environment node
// WO mend A6, 2026-11-28 (F4) — A VALUE THIS BUILD CANNOT JUDGE IS NEVER "AT ITS DEFAULT". A later VibeField may keep a
// staying prop this one does not declare; after a downgrade, an entry holding only such a name read as its kind's defaults
// alone (`keptAtDefaults` skipped every name it did not list), so a late loss dropped it as nothing worth keeping, and the
// value was gone. A name this build does not list now answers "not at its defaults", so the copy is kept as any is.
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { keptAtDefaults } from "../src/field/desk/homes/home-cell";
import {
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
  peerImport,
  WHERE_MADE,
} from "./desk-homes-fixture";

const HOME = "comp:behavior:vibefield_host:home";

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

describe("a value this build cannot judge (WO mend A6, F4)", () => {
  it("a later build's staying value alone never reads as its kind's defaults", () => {
    const a = desktop("a");
    opened.push(a);
    const widget = a.ce.catalog.widget(PANE);
    const kind = WHERE_MADE(PANE);
    if (widget === undefined || kind === undefined) throw new Error("no pane");
    expect(keptAtDefaults(widget, kind.travels, { laterBuildsName: "a value" })).toBe(false);
    // what this build declares still reads as it did
    expect(keptAtDefaults(widget, kind.travels, {})).toBe(true);
    expect(keptAtDefaults(widget, kind.travels, { url: "https://example.com/" })).toBe(false);
  });

  it("a late loss keeps an entry that holds only a later build's value, never drops it", async () => {
    const a = desktop("a");
    opened.push(a);
    const net = link([a]);
    a.start();
    await net.settleDown();
    iceMakes(a, PANE);
    await net.settleDown();
    const [key] = keysOf(a, PANE);
    if (key === undefined) throw new Error("no pane");
    expect(a.homes.stateOf(key)).toBe("here");
    // a later build kept a value of its own here; then this build came back (a downgrade)
    await a.store.door.set({ docId: DOC, key, patch: { laterBuildsName: "a value" } });
    expect(a.store.entries.get(key)?.props).toEqual({ laterBuildsName: "a value" });
    // the object's home is written over by a peer: a late loss here
    const doc = new LoroDoc();
    doc.import(a.session.store.exportSnapshot());
    const from = doc.oplogVersion();
    const entity = doc.getMap("entities").get(key);
    if (!(entity instanceof LoroMap)) throw new Error("no object");
    entity.set(HOME, { device: "local-b", at: "2026-11-28T00:00:00.000Z", how: "made" });
    doc.commit();
    peerImport(a, doc.export({ mode: "update", from }));
    for (let i = 0; i < 6; i += 1) await microtasks();
    expect(a.homes.stateOf(key)).toBe("elsewhere");
    expect(a.store.sets.some((s) => s.drop === true)).toBe(false);
    expect(a.store.entries.get(key)).toMatchObject({ props: { laterBuildsName: "a value" } });
  });
});
