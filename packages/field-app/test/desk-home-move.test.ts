// @vitest-environment node
// WO-3 (2026-11-27) — the legacy object's move: on the desktop whose claim stood, its staying props leave the board for
// the per-Mac store, once, in one transaction no undo takes back (the rows a board migration owes: a move interrupted
// midway and run again, an older build reading the board after it, an address never in a snapshot).
import type { Entity } from "@vibecook/ice";
import { paneAddressOf, SAMPLE_URL } from "@vibefield/plugin-browser-pane";
import { bindingOf } from "@vibefield/plugin-simulator";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { moveStays } from "../src/field/desk/homes/home-move";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  keysOf,
  microtasks,
  PANE,
  PHONE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";
const RUN = "pg-01JA7RUNAAAAAAAAAAAAAAAAAA";
const RUN_PAGE = "https://run-page.example/session/42";
const BINDING = {
  deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
  runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-1",
};

const opened: Desktop[] = [];
afterEach(() => {
  for (const d of opened.splice(0)) d.dispose();
});

/** A board with a pane and a phone made before homes, their private props on the board; no undo step of the person's. */
function oldBoard(onStood?: (d: Desktop, key: string, e: Entity) => void) {
  const a = desktop("a", undefined, onStood === undefined ? {} : { onStood });
  opened.push(a);
  const lay = (type: string, props: Record<string, unknown>, x: number) => {
    const widget = a.ce.catalog.widget(type);
    if (widget === undefined) throw new Error(`no ${type}`);
    return a.keyOf(
      a.ce.ops.spawnWidget(type, {
        x,
        y: 40,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props,
        undoable: false,
      }),
    );
  };
  const pane = lay(
    PANE,
    {
      url: SECRET,
      runAddress: RUN_PAGE,
      agentRun: RUN,
      muted: true,
      userAgent: "Mozilla/5.0 (test)",
      scheme: "dark",
      device: "phone",
      deviceScaleFactor: 3,
    },
    40,
  );
  const phone = lay(PHONE, { binding: BINDING, model: "iphone-air", finish: "sky-blue" }, 900);
  return { a, pane, phone };
}

const move = (a: Desktop, key: string, between?: () => void) =>
  moveStays({
    engine: a.ce,
    docId: DOC,
    key,
    door: a.store.door,
    whereMade: WHERE_MADE,
    ...(between === undefined ? {} : { between }),
  });

/** What an older build reads of a pane or a phone: its props, every group's cell merged, as the kind is handed them. */
const propsOf = (a: Desktop, key: string, groups: readonly string[]) =>
  Object.assign({}, ...groups.map((group) => cellOf(a, key, group))) as Record<string, unknown>;

describe("the move of a claimed object's staying props (WO-3)", () => {
  it("takes the staying props into the store and off the board, once its claim stood, in no undo step", async () => {
    // WO mend A (2026-11-28): the homes run the move themselves once the claim stands (homes.ts `tidy`)
    const { a, pane, phone } = oldBoard();
    a.start();
    await microtasks();
    expect(a.homeOf(pane)).toMatchObject({ device: "local-a", how: "claimed" });
    // nothing moves before the claim stood
    expect(a.store.sets).toEqual([]);
    a.settles.standAll();
    await microtasks();
    await microtasks();
    expect(a.store.entries.get(pane)).toEqual({
      key: pane,
      version: 1,
      moved: true,
      props: {
        url: SECRET,
        runAddress: RUN_PAGE,
        agentRun: RUN,
        muted: true,
        userAgent: "Mozilla/5.0 (test)",
        userAgentMode: "device",
        navigatorPlatform: "",
        inputMode: "device",
        // BP-S4 (2026-11-28): the pane's browser profile stays too; one made before profiles names none (Default)
        profile: "",
      },
      // WO mend A (the put-back, bounded): what it took, the board's own values before the claim, kept once
      took: {
        url: SECRET,
        runAddress: RUN_PAGE,
        agentRun: RUN,
        muted: true,
        userAgent: "Mozilla/5.0 (test)",
        userAgentMode: "device",
        navigatorPlatform: "",
        inputMode: "device",
        // BP-S4: and its browser profile as the board held it, its kind's default (BP mend 4, 2026-11-29)
        profile: "",
      },
    });
    expect(a.store.entries.get(phone)).toEqual({
      key: phone,
      version: 1,
      moved: true,
      props: { binding: BINDING },
      took: { binding: BINDING },
    });
    expect(cellOf(a, pane, "page")).toEqual({ url: SAMPLE_URL, runAddress: "" });
    expect(cellOf(a, pane, "props")).toMatchObject({ agentRun: "", muted: false, userAgent: "" });
    expect(JSON.parse(cellOf(a, phone, "props")["binding"] as string)).toEqual({
      deviceType: "",
      runtime: "",
    });
    // no undo step of its own: the person's undo has nothing to take back
    expect(a.ce.docs.undo()).toBe(false);
    expect(a.homes.stateOf(pane)).toBe("here");
  });

  it("keeps every travelling field of a shared cell byte for byte", async () => {
    const { a, pane, phone } = oldBoard();
    a.start();
    await microtasks();
    const travels = (cell: Record<string, unknown>, names: readonly string[]) =>
      JSON.stringify(names.map((name) => [name, cell[name]]));
    const paneBefore = travels(cellOf(a, pane, "props"), [
      "device",
      "deviceScaleFactor",
      "finish",
      "scheme",
    ]);
    const phoneBefore = travels(cellOf(a, phone, "props"), ["model", "finish"]);
    expect(await move(a, pane)).toBe("moved");
    expect(await move(a, phone)).toBe("moved");
    expect(
      travels(cellOf(a, pane, "props"), ["device", "deviceScaleFactor", "finish", "scheme"]),
    ).toBe(paneBefore);
    expect(travels(cellOf(a, phone, "props"), ["model", "finish"])).toBe(phoneBefore);
    expect(cellOf(a, pane, "props")).toMatchObject({ scheme: "dark", device: "phone" });
  });

  it("run again after an interruption AFTER the store's write: the store keeps its values, the board is cleared", async () => {
    const { a, pane } = oldBoard();
    a.start();
    await microtasks();
    await expect(
      move(a, pane, () => {
        throw new Error("the window closed between the two halves");
      }),
    ).rejects.toThrow(/window closed/);
    // halfway: the store has the values, the board still has them
    expect(a.store.entries.get(pane)?.moved).toBe(true);
    expect(cellOf(a, pane, "page")["url"]).toBe(SECRET);
    expect(await move(a, pane)).toBe("moved");
    // the store was written once: the second run read it and wrote nothing over it
    expect(a.store.sets).toHaveLength(1);
    expect(a.store.entries.get(pane)?.props["url"]).toBe(SECRET);
    expect(cellOf(a, pane, "page")).toEqual({ url: SAMPLE_URL, runAddress: "" });
  });

  it("run again after an interruption BEFORE the store's write: nothing kept, nothing cleared, then both", async () => {
    const { a, pane } = oldBoard();
    a.start();
    await microtasks();
    a.store.fail.beforeNext = true;
    await expect(move(a, pane)).rejects.toThrow(/fieldd went away/);
    expect(a.store.entries.has(pane)).toBe(false);
    expect(cellOf(a, pane, "page")["url"]).toBe(SECRET);
    expect(await move(a, pane)).toBe("moved");
    expect(a.store.entries.get(pane)).toMatchObject({ moved: true, props: { url: SECRET } });
    expect(cellOf(a, pane, "page")).toEqual({ url: SAMPLE_URL, runAddress: "" });
    // and a third run does nothing at all
    expect(await move(a, pane)).toBe("moved");
    expect(a.store.sets).toHaveLength(1);
  });

  it("finishes a move interrupted after its store write at the next show, once the claim settles again (WO mend A)", async () => {
    const { a, pane } = oldBoard();
    a.start();
    await microtasks();
    // the first show closes while its claims settle, its pane's store half written (as an interrupted move leaves it)
    a.homes.dispose();
    a.settles.waits.splice(0);
    await a.store.door.set({ docId: DOC, key: pane, patch: { url: SECRET }, moved: true });
    expect(cellOf(a, pane, "page")["url"]).toBe(SECRET);
    // the next show: this desktop again, its fieldd's store as it was. Both claims settle again, a round after this show
    // alone (A1); WO mend A2 (R5): the pane, whose move already landed, runs meanwhile, and its board's half is finished
    a.start();
    await microtasks();
    expect(a.settles.waits.map((wait) => wait.saved)).toEqual([true, true]);
    expect(a.homes.stateOf(pane)).toBe("here");
    expect(cellOf(a, pane, "page")).toEqual({ url: SAMPLE_URL, runAddress: "" });
    a.settles.standAll();
    await microtasks();
    await microtasks();
    expect(a.homes.stateOf(pane)).toBe("here");
    // the store's half was not written again: the move found it moved, and finished the board's half
    expect(a.store.entries.get(pane)).toMatchObject({
      version: 1,
      moved: true,
      props: { url: SECRET },
    });
  });

  it("leaves a pane an older build reads at the sample page, with no home service", async () => {
    const { a, pane } = oldBoard();
    a.start();
    await microtasks();
    // before: an older build reads the run's page off the board (a pane naming a run is at its run address)
    expect(paneAddressOf(propsOf(a, pane, ["props", "page"]))).toEqual({
      url: RUN_PAGE,
      live: true,
      run: true,
    });
    await move(a, pane);
    // the pane's own reader, as an older build runs it on the board alone
    expect(paneAddressOf(propsOf(a, pane, ["props", "page"]))).toEqual({
      url: SAMPLE_URL,
      live: false,
      run: false,
    });
  });

  it("leaves a phone an older build reads unbound, with no home service", async () => {
    const { a, phone } = oldBoard();
    a.start();
    await microtasks();
    // before: an older build binds the phone to the device it names
    expect(bindingOf(propsOf(a, phone, ["props"]))).toEqual(BINDING);
    await move(a, phone);
    // the phone's own reader, as an older build runs it on the board alone
    expect(bindingOf(propsOf(a, phone, ["props"]))).toBeUndefined();
  });

  it("leaves no address in the board's snapshot: no url, run address or run in its state, nor in a shallow one", async () => {
    const { a, pane, phone } = oldBoard();
    a.start();
    await microtasks();
    const PRIVATE = [SECRET, RUN_PAGE, RUN, "mail.example.com", "run-page.example"];
    /** what a reader of the bytes finds, decoded (Loro compresses, so plain bytes prove nothing): the document's state,
     * and every older version its history can check out */
    const readOf = (bytes: Uint8Array) => {
      const doc = new LoroDoc();
      doc.import(bytes);
      const state = JSON.stringify(doc.toJSON());
      let history = "";
      for (const changes of doc.getAllChanges().values())
        for (const change of changes) {
          doc.checkout([{ peer: change.peer, counter: change.counter + change.length - 1 }]);
          history += JSON.stringify(doc.toJSON());
        }
      return { state, history };
    };
    /** what another desktop opening the board's saved envelope reads of every object */
    const openedBy = (bytes: Uint8Array): string => {
      const other = desktop("reader", bytes);
      opened.push(other);
      return JSON.stringify(
        [pane, phone].map((key) =>
          propsOf(other, key, key === pane ? ["props", "page"] : ["props"]),
        ),
      );
    };
    // the reads can see them: before the move, the export's state and an opened envelope carry all three
    const before = readOf(a.session.store.exportSnapshot());
    const openedBefore = openedBy(a.session.exportEnvelope(2));
    for (const value of [SECRET, RUN_PAGE, RUN]) {
      expect(before.state).toContain(value);
      expect(openedBefore).toContain(value);
    }
    await move(a, pane);
    await move(a, phone);
    const full = readOf(a.session.store.exportSnapshot());
    const shallow = readOf(a.session.store.exportSnapshot({ mode: "shallow" }));
    const openedAfter = openedBy(a.session.exportEnvelope(3));
    for (const value of PRIVATE) {
      expect(full.state, value).not.toContain(value);
      expect(openedAfter, value).not.toContain(value);
      expect(shallow.state, value).not.toContain(value);
      expect(shallow.history, value).not.toContain(value);
    }
    // what the move cannot do: the values written before the change stay in a FULL export's history (Loro keeps every
    // op until a shallow compaction), where a reader that checks out an older version finds them
    expect(full.history).toContain(SECRET);
    expect(keysOf(a, PANE)).toEqual([pane]);
  });
});
