// @vitest-environment node
// WO-3 (2026-11-27) — the window's side of fieldd's `objects.home.*` doors: what it reads is what the contract says
// (the fixtures parsed here as fieldd and contracts parse them, EL9), and an answer that does not parse is refused.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OBJECT_HOME_LIMITS, type ObjectsHomeSnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { homeDoorOver } from "../src/field/desk/homes/home-door";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../contracts/fixtures", name),
      "utf8",
    ),
  );

function clientOf(answers: Record<string, unknown>, frames: unknown[] = []) {
  const asked: { method: string; params: unknown }[] = [];
  const client = {
    request: async (method: string, params?: unknown) => {
      asked.push({ method, params });
      return answers[method];
    },
    subscribe: async (
      method: string,
      params: unknown,
      onEvent: (payload: unknown, kind?: "delta" | "snapshot") => void,
    ) => {
      asked.push({ method, params });
      // frames that come before the snapshot is answered, as a fast change can
      for (const frame of frames) onEvent(frame, "delta");
      return { snapshot: answers[method], unsubscribe: () => undefined };
    },
  };
  return { client: client as never, asked };
}

describe("the window's door to the per-Mac store (WO-3)", () => {
  it("reads the snapshot fixture as fieldd sends it, and each whole frame after it, in order", async () => {
    const snapshot = fixture("objects-home.snapshot.json") as ObjectsHomeSnapshot;
    const later = { ...snapshot, entries: snapshot.entries.slice(1) };
    const { client, asked } = clientOf({ "objects.home.subscribe": snapshot }, [later]);
    const seen: ObjectsHomeSnapshot[] = [];
    const off = await homeDoorOver(client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(asked).toEqual([{ method: "objects.home.subscribe", params: { docId: "doc-main" } }]);
    expect(seen.map((frame) => frame.entries.length)).toEqual([2, 1]);
    expect(seen[0]?.device).toBe(snapshot.device);
    expect(seen[0]?.entries[0]?.props["url"]).toBe("https://mail.example.com/inbox");
    off();
  });

  it("drops a frame its contract does not say, never handing it on as a value", async () => {
    const snapshot = fixture("objects-home.snapshot.json");
    const { client } = clientOf({ "objects.home.subscribe": snapshot }, [
      { docId: "doc-main", device: "", entries: "none" },
    ]);
    const seen: unknown[] = [];
    await homeDoorOver(client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(seen).toHaveLength(1);
  });

  it("sends each set fixture as it stands and reads the answers; refuses an answer that does not parse", async () => {
    const sets = fixture("objects-home-set.valid.json") as never[];
    const { client, asked } = clientOf({
      "objects.home.set": { entry: { key: "peer-a-7", version: 4, props: { muted: true } } },
      "objects.home.get": { device: "local-a", entry: null },
    });
    const door = homeDoorOver(client);
    for (const set of sets)
      await expect(door.set(set)).resolves.toMatchObject({ entry: { version: 4 } });
    expect(asked.map((ask) => ask.params)).toEqual(sets);
    await expect(door.get("doc-main", "peer-a-7")).resolves.toEqual({
      device: "local-a",
      entry: null,
    });
    const bad = clientOf({ "objects.home.get": { entry: "no" } });
    await expect(homeDoorOver(bad.client).get("doc-main", "k")).rejects.toThrow(
      /objects\.home\.get answered what its contract does not say/,
    );
  });
});

describe("the door's frames, whole and entry by entry (WO mend A, 2026-11-28, A5)", () => {
  it("takes a reconnect's fresh snapshot as a whole frame, never throwing it away", async () => {
    const snapshot = fixture("objects-home.snapshot.json") as ObjectsHomeSnapshot;
    let push: ((payload: unknown, kind?: "delta" | "snapshot") => void) | undefined;
    const client = {
      request: async () => undefined,
      subscribe: async (_m: string, _p: unknown, onEvent: typeof push) => {
        push = onEvent;
        return { snapshot, unsubscribe: () => undefined };
      },
    };
    const seen: ObjectsHomeSnapshot[] = [];
    await homeDoorOver(client as never).subscribe("doc-main", (frame) => seen.push(frame));
    // the client reconnected while fieldd stayed up: it replays the subscription with a fresh snapshot
    push?.({ ...snapshot, entries: [] }, "snapshot");
    expect(seen.map((frame) => frame.entries.length)).toEqual([2, 0]);
  });

  it("drops one entry that does not parse, never the frame, and names its key", async () => {
    const snapshot = fixture("objects-home.snapshot.json") as ObjectsHomeSnapshot;
    const bad = { key: "k-bad", version: 0, props: {} };
    const { client } = clientOf({
      "objects.home.subscribe": { ...snapshot, entries: [...snapshot.entries, bad] },
    });
    const seen: { entries: unknown[]; unread?: readonly string[] | undefined }[] = [];
    await homeDoorOver(client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.entries).toHaveLength(snapshot.entries.length);
    expect(seen[0]?.unread).toEqual(["k-bad"]);
  });
});

describe("the keys fieldd names unread (WO mend A2, 2026-11-28, R7)", () => {
  it("hands them on in the frame, beside those the window cannot read itself", async () => {
    const snapshot = fixture("objects-home.snapshot.json") as ObjectsHomeSnapshot;
    const bad = { key: "k-bad", version: 0, props: {} };
    const whole = clientOf({ "objects.home.subscribe": { ...snapshot, unread: ["k-later"] } });
    const seen: ObjectsHomeSnapshot[] = [];
    await homeDoorOver(whole.client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(seen[0]?.unread).toEqual(["k-later"]);
    const mixed = clientOf({
      "objects.home.subscribe": {
        ...snapshot,
        entries: [...snapshot.entries, bad],
        unread: ["k-later"],
      },
    });
    await homeDoorOver(mixed.client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(seen[1]?.unread).toEqual(["k-later", "k-bad"]);
  });

  it("never drops a frame for its unread list: one past the contract's bound, or with a key that is none (WO mend A3, T7)", async () => {
    const snapshot = fixture("objects-home.snapshot.json") as ObjectsHomeSnapshot;
    const many = Array.from({ length: OBJECT_HOME_LIMITS.UNREAD + 44 }, (_, i) => `k-later-${i}`);
    const over = clientOf({
      "objects.home.subscribe": { ...snapshot, unread: [...many, 7] },
    });
    const seen: ObjectsHomeSnapshot[] = [];
    await homeDoorOver(over.client).subscribe("doc-main", (frame) => seen.push(frame));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.entries).toEqual(snapshot.entries);
    expect(seen[0]?.unread).toEqual(many);
  });
});
