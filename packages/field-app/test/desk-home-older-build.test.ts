// @vitest-environment node
// WO-2 (2026-11-27) — an older build reads a board whose objects carry homes (the home stamp's own migration row).
// Nothing this file imports defines the home cell (homes/home-cell.ts): its engines are a build from before WO-2 as far
// as that cell goes, and the row holds strata's own word that it could not resolve the name, so an import that brings the
// cell into this file reds it rather than passing for the wrong reason. The cell written here is the cell WO-2 writes:
// desk-homes.test.ts holds that, against this build.
import { type CanvasEngine, type DocSession, type Entity, setWidgetProps } from "@vibecook/ice";
import { LoroDoc, LoroMap } from "loro-crdt";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFieldEngine } from "../src/field-engine";
import { bothKinds, HOME_CELL, metaWordsOf, rawCellsOf } from "./desk-kinds-bundled";

const PANE = "vibefield.browser-pane";
const HOME = {
  device: "local-0f3c9a52-7d1e-4b8a-9c3f-2e5d6a7b8c9d",
  how: "claimed",
  at: "2026-11-27T06:00:00.000Z",
};

interface Older {
  readonly ce: CanvasEngine;
  readonly session: DocSession;
}
const built: Older[] = [];
afterEach(() => {
  for (const { ce } of built.splice(0)) ce.dispose();
  vi.restoreAllMocks();
});

/** An older build's desk: a new board, or the saved board `bytes`. */
function olderBuild(bytes?: Uint8Array): Older {
  const ce = createFieldEngine(bothKinds());
  let session: DocSession;
  if (bytes === undefined) session = ce.docs.create();
  else {
    const opened = ce.docs.open(bytes);
    if (!opened.ok) throw new Error(`the older build would not open the board: ${opened.reason}`);
    session = opened.session;
  }
  ce.step(1);
  const older = { ce, session };
  built.push(older);
  return older;
}

/** What the kind is handed: each of its groups' cells. */
function propsOf(older: Older, e: Entity): Record<string, unknown> {
  older.ce.world.sync();
  const widget = older.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  return Object.fromEntries(
    widget.groups.map((group) => [group.name, older.ce.world.get(e, group.component)]),
  );
}

/** A newer desktop's write of the object's home, carried here as its save carries it: one Loro update. */
function newerClaims(older: Older, key: string, words: Record<string, unknown> = {}): Uint8Array {
  const newer = new LoroDoc();
  newer.import(older.session.store.exportSnapshot());
  const from = newer.oplogVersion();
  const entity = newer.getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error(`no object ${key}`);
  entity.set(HOME_CELL, HOME);
  for (const [word, value] of Object.entries(words)) newer.getMap("meta").set(word, value);
  newer.commit();
  return newer.export({ mode: "update", from });
}

describe("an older build reading a board whose objects carry homes (WO-2)", () => {
  it("skips the home it cannot read, keeps the board writable and the object's props as they were", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const old = olderBuild();
    const widget = old.ce.catalog.widget(PANE);
    if (widget === undefined) throw new Error("no pane");
    const e = old.ce.ops.spawnWidget(PANE, {
      x: 0,
      y: 0,
      w: widget.defaultSize.w,
      h: widget.defaultSize.h,
      props: { url: "https://a.example/", scheme: "dark" },
      undoable: false,
    });
    old.ce.world.sync();
    const key = old.session.store.keyOf(e) as string;
    const before = propsOf(old, e);
    const meta = metaWordsOf(old.session.store.exportSnapshot());
    old.session.applyRemote(newerClaims(old, key));
    old.ce.step(1);
    // strata's word: it cannot resolve the cell, so it skips it and binds it to nothing
    expect(warn.mock.calls.map((call) => String(call[0])).join("\n")).toContain(
      'durable component "behavior:vibefield_host:home" is unresolved',
    );
    expect(old.session.readOnly).toBe(false);
    expect(metaWordsOf(old.session.store.exportSnapshot())).toEqual(meta);
    expect(propsOf(old, e)).toEqual(before);
    // its own edits keep the home, as the newer desktop wrote it
    setWidgetProps(old.session.store, old.ce.world, e, { muted: true });
    old.ce.world.sync();
    expect(propsOf(old, e)["props"]).toMatchObject({ muted: true, scheme: "dark" });
    expect(rawCellsOf(old.session.store.exportSnapshot(), key)[HOME_CELL]).toEqual(HOME);
    // its copy carries none: a newer build then claims the copy as any object made before homes
    old.ce.ops.setSelection([e]);
    const [copy] = old.ce.ops.duplicateSelection();
    if (copy === undefined) throw new Error("no copy made");
    old.ce.world.sync();
    const copyKey = old.session.store.keyOf(copy) as string;
    expect(rawCellsOf(old.session.store.exportSnapshot(), copyKey)[HOME_CELL]).toBeUndefined();
    // and the board it saves opens again in an older build, writable, the home still on the object
    const reopened = olderBuild(old.session.exportEnvelope(2));
    expect(reopened.session.readOnly).toBe(false);
    expect(rawCellsOf(reopened.session.store.exportSnapshot(), key)[HOME_CELL]).toEqual(HOME);
    const again = reopened.session.store.resolve(key as never) as Entity | undefined;
    if (again === undefined) throw new Error("the object did not come back");
    expect(propsOf(reopened, again)["page"]).toEqual({ url: "https://a.example/", runAddress: "" });
  });
});
