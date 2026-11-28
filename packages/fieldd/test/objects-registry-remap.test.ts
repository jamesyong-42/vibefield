// WO mend B (2026-11-28; B1) — AN AGENT'S UNDO OF A REMOVE moves the
// object's ref to the key its re-spawn took (OB-D11). The window may keep the re-spawned object's props under that new
// key BEFORE fieldd's remap lands (its `madeHere`, or the kind's own write as its face mounts), which mints a second
// record for the key. The remap MERGES that record's kept props into the ref that follows the object, and the stray ref
// goes: one record per key, so the frame never carries a stale entry back and a drop takes every value.
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OBJECT_RECORD_FORMAT, type ObjectRecord, type ObjectRef } from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { describe, expect, it, onTestFinished } from "vitest";
import { ObjectsRegistry } from "../src/objects/registry";
import { ObjectsStore } from "../src/objects/store";

const DOC = "doc-1";
const PANE = "vibefield.browser-pane";

/** A store over memory, as the registry writes through it: what it holds, and what it forgot. */
function memoryStore() {
  const held = new Map<ObjectRef, ObjectRecord>();
  const forgotten: ObjectRef[] = [];
  const grants: { ref: ObjectRef; holder: string; how: "placed" | "handed"; at: number }[] = [];
  const store = {
    boot: () => [],
    readable: () => undefined,
    homeUnread: () => false,
    write: (record: ObjectRecord) => {
      held.set(record.ref, record);
    },
    forget: (ref: ObjectRef) => {
      held.delete(ref);
      forgotten.push(ref);
    },
    close: () => undefined,
    grants: {
      on: (ref: ObjectRef) => grants.filter((g) => g.ref === ref),
      of: (ref: ObjectRef, holder: string) =>
        grants.find((g) => g.ref === ref && g.holder === holder),
      give: (entry: (typeof grants)[number]) => {
        grants.push(entry);
      },
      take: (match: (g: (typeof grants)[number]) => boolean) => {
        const out = grants.filter(match);
        for (const g of out) grants.splice(grants.indexOf(g), 1);
        return out;
      },
    },
  };
  return { store, held, forgotten, grants };
}

function registryOver(memory: ReturnType<typeof memoryStore>) {
  let n = 0;
  return new ObjectsRegistry({
    store: memory.store as never,
    mint: () => {
      n += 1;
      return `vf:obj/ref0000${n}` as ObjectRef;
    },
  });
}

describe("an agent's undo of a remove: fieldd's registry names one record per key (WO mend B, B1)", () => {
  it("merges a keep under the new key into the ref that follows the object, and drops the stray ref", () => {
    const memory = memoryStore();
    const r = registryOver(memory);
    const r1 = r.refFor(DOC, "old-key", PANE);
    r.setHome(DOC, "old-key", { patch: { url: "https://mail.example/inbox", agentRun: "run-1" } });
    r.setHome(DOC, "old-key", { patch: { url: "https://mail.example/inbox?2" } });
    // the window's madeHere(e, back.stays) after the undo's spawn, before its answer reaches fieldd
    r.setHome(DOC, "new-key", { patch: { url: "https://mail.example/inbox", agentRun: "run-1" } });
    const stray = r.find(DOC, "new-key");
    expect(stray).not.toBe(r1);
    // the answer: OB-D11's remap of the old ref to the new key
    r.remap(r1, "new-key");
    const entries = r.homesOn(DOC);
    expect(entries.filter((e) => e.key === "new-key")).toHaveLength(1);
    expect(entries).toHaveLength(1);
    // the ref that follows the object is the agent's, and it holds the newest values, at a version past both
    expect(r.find(DOC, "new-key")).toBe(r1);
    expect(r.homeOf(DOC, "new-key")).toMatchObject({
      props: { url: "https://mail.example/inbox", agentRun: "run-1" },
      version: 3,
    });
    // the stray ref is gone from memory and from the disk; the old key names nothing
    if (stray === undefined) throw new Error("no stray ref was minted");
    expect(r.get(stray)).toBeUndefined();
    expect(memory.forgotten).toEqual([stray]);
    expect(memory.held.has(stray)).toBe(false);
    expect(r.find(DOC, "old-key")).toBeUndefined();
    // a drop takes every value: nothing of the object is left kept
    expect(r.dropHome(DOC, "new-key")).toBe(true);
    expect(r.homesOn(DOC)).toEqual([]);
  });

  it("keeps the move's mark from either record, and hands the stray ref's grants to the one that follows", () => {
    const memory = memoryStore();
    const r = registryOver(memory);
    const r1 = r.refFor(DOC, "old-key", PANE);
    r.setHome(DOC, "old-key", {
      patch: { url: "https://a.example/" },
      moved: true,
      took: { url: "https://a.example/" },
    });
    r.setHome(DOC, "new-key", { patch: { muted: true } });
    const stray = r.find(DOC, "new-key");
    if (stray === undefined) throw new Error("no stray ref was minted");
    r.grant(stray, "run-2", "handed", 5);
    r.remap(r1, "new-key");
    // WO mend A2, 2026-11-28: what the move took is kept through the merge, for a late loss's put-back
    expect(r.homeOf(DOC, "new-key")).toMatchObject({
      props: { url: "https://a.example/", muted: true },
      moved: true,
      took: { url: "https://a.example/" },
    });
    expect(r.grantOf(r1, "run-2")).toMatchObject({ how: "handed" });
    expect(r.grantsOn(stray)).toEqual([]);
  });

  it("moves the ref alone when nothing else names the new key, as before", () => {
    const memory = memoryStore();
    const r = registryOver(memory);
    const r1 = r.refFor(DOC, "old-key", PANE);
    r.setHome(DOC, "old-key", { patch: { url: "https://a.example/" } });
    r.remap(r1, "new-key");
    expect(r.find(DOC, "new-key")).toBe(r1);
    expect(r.homeOf(DOC, "new-key")).toMatchObject({ props: { url: "https://a.example/" } });
    expect(memory.forgotten).toEqual([]);
  });
});

// WO mend B2 (2026-11-28) — the merge keeps what the move took (the older entry's first) and drops the gone mark: the
// object is on its board again. And a stray name the disk will not let go is said in the log, and the remap stands.
describe("an undo's remap keeps what each entry says (WO mend B2)", () => {
  const record = (ref: string, key: string, home: Record<string, unknown>): ObjectRecord =>
    ({ format: OBJECT_RECORD_FORMAT, ref, docId: DOC, key, kind: PANE, grants: [], home }) as never;

  function bootedOver(records: readonly ObjectRecord[]) {
    const memory = memoryStore();
    const store = { ...memory.store, boot: () => [...records] };
    const r = new ObjectsRegistry({ store: store as never });
    r.boot();
    return { r, memory };
  }

  it("keeps what the move took, the older entry's first, and the newer's props over the older's", () => {
    const { r } = bootedOver([
      record("vf:obj/oldoldol", "old-key", {
        version: 2,
        props: { url: "https://a.example/" },
        moved: true,
        took: { url: "https://board.example/" },
      }),
      record("vf:obj/strayabc", "new-key", {
        version: 1,
        props: { muted: true },
        took: { url: "https://later.example/" },
      }),
    ]);
    r.remap("vf:obj/oldoldol" as ObjectRef, "new-key");
    expect(r.homeOf(DOC, "new-key")).toEqual({
      key: "new-key",
      version: 3,
      props: { url: "https://a.example/", muted: true },
      moved: true,
      took: { url: "https://board.example/" },
    });
  });

  it("takes what the move took from the newer entry when the older has none", () => {
    const { r } = bootedOver([
      record("vf:obj/oldoldol", "old-key", { version: 1, props: { url: "https://a.example/" } }),
      record("vf:obj/strayabc", "new-key", {
        version: 1,
        props: {},
        moved: true,
        took: { url: "https://board.example/" },
      }),
    ]);
    r.remap("vf:obj/oldoldol" as ObjectRef, "new-key");
    expect(r.homeOf(DOC, "new-key")).toMatchObject({ took: { url: "https://board.example/" } });
  });

  it("drops the gone mark, merged or moved alone: the object is on its board again", () => {
    // the window marked the removed object's entry gone (WO mend A's mark), and the undo brought it back
    const merged = registryOver(memoryStore());
    const m1 = merged.refFor(DOC, "old-key", PANE);
    merged.setHome(DOC, "old-key", { patch: { url: "https://a.example/" } });
    merged.markHomeGone(DOC, "old-key", true);
    merged.setHome(DOC, "new-key", { patch: { muted: true } });
    merged.remap(m1, "new-key");
    expect(merged.homeOf(DOC, "new-key")).not.toHaveProperty("gone");
    const alone = registryOver(memoryStore());
    const a1 = alone.refFor(DOC, "old-key", PANE);
    alone.setHome(DOC, "old-key", { patch: { url: "https://a.example/" } });
    alone.markHomeGone(DOC, "old-key", true);
    expect(alone.homeOf(DOC, "old-key")).toMatchObject({ gone: true });
    alone.remap(a1, "new-key");
    expect(alone.homeOf(DOC, "new-key")).toEqual({
      key: "new-key",
      version: 2,
      props: { url: "https://a.example/" },
    });
  });

  it("a stray name the disk will not let go is said in the log, and the remap stands", () => {
    const root = mkdtempSync(join(tmpdir(), "vf-remap-"));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    const events: string[] = [];
    const logger: Logger = {
      child: () => logger,
      trace: () => undefined,
      debug: () => undefined,
      info: () => undefined,
      warn: (event) => void events.push(event),
      error: (event) => void events.push(event),
      fatal: () => undefined,
      isLevelEnabled: () => true,
    };
    const dir = join(root, "objects");
    const store = new ObjectsStore({ dir, keyPath: join(root, "objects.key"), logger });
    const r = new ObjectsRegistry({ store });
    r.boot();
    const r1 = r.refFor(DOC, "old-key", PANE);
    r.setHome(DOC, "old-key", { patch: { url: "https://a.example/" } });
    r.setHome(DOC, "new-key", { patch: { muted: true } });
    const stray = r.find(DOC, "new-key");
    if (stray === undefined) throw new Error("no stray ref was minted");
    // the stray's file is a folder with something in it now: the disk will not unlink it
    const file = join(dir, `${stray.slice("vf:obj/".length)}.json`);
    renameSync(file, `${file}.aside`);
    mkdirSync(file);
    writeFileSync(join(file, "held"), "");
    expect(() => r.remap(r1, "new-key")).not.toThrow();
    expect(r.find(DOC, "new-key")).toBe(r1);
    expect(r.homeOf(DOC, "new-key")).toMatchObject({
      props: { url: "https://a.example/", muted: true },
    });
    expect(events).toContain("fieldd.objects.forget_failed");
    store.close();
  });
});

// WO mend B3 (2026-11-28) — a failed forget never shadows the merged record. A remap whose stray name the disk would not
// let go leaves two records for one key; at fieldd's next start the one whose kept props are the newer (the merge's
// version is past both) holds the key, and the other is forgotten again. On a real store, both read orders.
describe("a failed forget never shadows the merged record at the next start (WO mend B3)", () => {
  for (const [merged, stray] of [
    ["vf:obj/aaaa0001", "vf:obj/zzzz0002"],
    ["vf:obj/zzzz0001", "vf:obj/aaaa0002"],
  ] as const)
    it(`the merged record holds its key, read ${merged < stray ? "first" : "last"}, and the stray goes`, () => {
      const root = mkdtempSync(join(tmpdir(), "vf-twins-"));
      onTestFinished(() => rmSync(root, { recursive: true, force: true }));
      const dir = join(root, "objects");
      const keyPath = join(root, "objects.key");
      const before = new ObjectsStore({ dir, keyPath });
      before.boot();
      // what the disk holds after a remap whose forget failed: the stray minted for the new key, and the merge
      before.write({
        format: OBJECT_RECORD_FORMAT,
        ref: stray,
        docId: DOC,
        key: "new-key",
        kind: PANE,
        grants: [],
        home: { version: 1, props: { muted: true } },
      } as never);
      before.write({
        format: OBJECT_RECORD_FORMAT,
        ref: merged,
        docId: DOC,
        key: "new-key",
        kind: PANE,
        grants: [],
        home: { version: 3, props: { url: "https://a.example/", muted: true } },
      } as never);
      before.close();
      const store = new ObjectsStore({ dir, keyPath });
      const r = new ObjectsRegistry({ store });
      r.boot();
      expect(r.find(DOC, "new-key")).toBe(merged);
      expect(r.homeOf(DOC, "new-key")).toMatchObject({
        version: 3,
        props: { url: "https://a.example/", muted: true },
      });
      expect(r.get(stray as ObjectRef)).toBeUndefined();
      expect(existsSync(join(dir, `${stray.slice("vf:obj/".length)}.json`))).toBe(false);
      store.close();
    });
});
