import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  decodePresenceFrom,
  encodePresenceFrom,
  LANE_FRAME,
  PRESENCE_FROM_PEER_MAX_BYTES,
} from "../src/doclane";
import { DOC_LANE_ACCEPTS } from "../src/docs";
import {
  AT_WORK_SHARE_LIMITS,
  AtWorkHereFacet,
  OBJECT_HOME_CELL,
  readAtWorkShared,
} from "../src/objects";

// WO mend B (2026-11-28; the panel's E5, E11a and E4) — contracts first for what the windows of the person's desktops
// tell each other through the board's presence room, and for the room's word on who sent it.
//  - E5: the facet's name, its value, the shared rows, their bounds and the home cell's name live here, with a fixture.
//  - E11a: a shared row carries no `run` (a run's pane's run is a prop that stays on its Mac): a mark is the home's id.
//  - E4: every string a peer's row carries is bounded, and the room hands the window the peer a snapshot came from.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const FACET = JSON.parse(readFileSync(join(FIXTURES, "at-work-here.valid.json"), "utf8"));

const row = (over: Record<string, unknown> = {}) => ({
  mark: "m1",
  handle: "claude·2",
  agent: "claude-code",
  state: "acting",
  since: 1,
  ...over,
});
const share = (agents: unknown[], key = "k1") => JSON.stringify([{ key, agents }]);

describe("the at-work share (WO mend B, B8)", () => {
  it("reads the fixture: its desktop, and each row's words, the mark the home dealt, no run", () => {
    const facet = AtWorkHereFacet.parse(FACET);
    const [object] = readAtWorkShared(facet.rows);
    expect(object?.key).toBe("k1");
    expect(object?.agents.map((a) => a.mark)).toEqual(["m1", "m2"]);
    expect(object?.agents[0]).toMatchObject({
      lastChange: { label: "Opened the inbox" },
      project: { name: "vibe-field" },
      startedBy: "sp-abc123",
    });
    expect(object?.agents[1]?.spark).toBe("sp-abc123");
    for (const agent of object?.agents ?? []) expect(agent).not.toHaveProperty("run");
  });

  it("names the facet and the home's cell here, as the window spells them", () => {
    expect(AT_WORK_SHARE_LIMITS.FACET).toBe("vibefield.desk.atWorkHere");
    expect(OBJECT_HOME_CELL).toBe("vibefield_host:home");
  });

  it("never reads on what a sender put beside a row's fields: a run, a project's colour", () => {
    const [object] = readAtWorkShared(
      share([row({ run: "run_7a9c", project: { name: "vibe-field", seq: 3, ink: 2 } })]),
    );
    expect(object?.agents[0]).toEqual({ ...row(), project: { name: "vibe-field" } });
  });

  it("bounds every string a peer's row carries: one past its bound drops the row, or its label alone", () => {
    const long = (n: number) => "x".repeat(n + 1);
    expect(
      readAtWorkShared(share([row({ handle: long(AT_WORK_SHARE_LIMITS.HANDLE_CHARS) })])),
    ).toEqual([]);
    expect(
      readAtWorkShared(share([row({ agent: long(AT_WORK_SHARE_LIMITS.AGENT_CHARS) })])),
    ).toEqual([]);
    expect(readAtWorkShared(share([row({ mark: long(AT_WORK_SHARE_LIMITS.MARK_CHARS) })]))).toEqual(
      [],
    );
    expect(readAtWorkShared(share([row()], long(AT_WORK_SHARE_LIMITS.KEY_CHARS)))).toEqual([]);
    const [labelled] = readAtWorkShared(
      share([row({ lastChange: { label: long(AT_WORK_SHARE_LIMITS.LABEL_CHARS) } })]),
    );
    expect(labelled?.agents[0]).toEqual(row());
    // and a share past its bytes, or past its objects or agents, is read no further
    expect(readAtWorkShared("x".repeat(AT_WORK_SHARE_LIMITS.BYTES + 1))).toEqual([]);
    const many = JSON.stringify(
      Array.from({ length: AT_WORK_SHARE_LIMITS.OBJECTS + 5 }, (_, i) => ({
        key: `k${i}`,
        agents: [row()],
      })),
    );
    expect(readAtWorkShared(many)).toHaveLength(AT_WORK_SHARE_LIMITS.OBJECTS);
    const crowd = readAtWorkShared(
      share(
        Array.from({ length: AT_WORK_SHARE_LIMITS.AGENTS + 4 }, (_, i) => row({ mark: `m${i}` })),
      ),
    );
    expect(crowd[0]?.agents).toHaveLength(AT_WORK_SHARE_LIMITS.AGENTS);
  });

  it("drops a bad row alone, and an object with none", () => {
    const [object] = readAtWorkShared(share([row(), { handle: "no mark" }, row({ mark: "m2" })]));
    expect(object?.agents.map((a) => a.mark)).toEqual(["m1", "m2"]);
    expect(readAtWorkShared(share([{ nothing: true }]))).toEqual([]);
    expect(readAtWorkShared("{not json")).toEqual([]);
    expect(readAtWorkShared(42)).toEqual([]);
  });
});

describe("the room says who sent a presence snapshot (WO mend B, B6)", () => {
  it("frames the peer beside the bytes, and reads them back", () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const framed = encodePresenceFrom("nPeer123CNTRL", bytes);
    expect(decodePresenceFrom(framed)).toEqual({ peer: "nPeer123CNTRL", snapshot: bytes });
    expect(LANE_FRAME.PRESENCE_FROM).toBe(13);
    expect(DOC_LANE_ACCEPTS.PRESENCE_FROM).toBe("presence-from");
  });

  it("refuses to frame a peer it cannot carry, and reads structural garbage as no sender", () => {
    expect(() => encodePresenceFrom("", new Uint8Array())).toThrow();
    expect(() =>
      encodePresenceFrom("p".repeat(PRESENCE_FROM_PEER_MAX_BYTES + 1), new Uint8Array()),
    ).toThrow();
    expect(decodePresenceFrom(new Uint8Array())).toBeNull();
    expect(decodePresenceFrom(new Uint8Array([9, 1, 2]))).toBeNull();
    expect(decodePresenceFrom(new Uint8Array([2, 0xff, 0xfe, 7]))).toBeNull();
  });
});
