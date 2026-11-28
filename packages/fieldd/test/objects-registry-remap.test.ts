// WO mend B (2026-11-28; B1) — AN AGENT'S UNDO OF A REMOVE moves the
// object's ref to the key its re-spawn took (OB-D11). The window may keep the re-spawned object's props under that new
// key BEFORE fieldd's remap lands (its `madeHere`, or the kind's own write as its face mounts), which mints a second
// record for the key. The remap MERGES that record's kept props into the ref that follows the object, and the stray ref
// goes: one record per key, so the frame never carries a stale entry back and a drop takes every value.
import type { ObjectRecord, ObjectRef } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { ObjectsRegistry } from "../src/objects/registry";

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
