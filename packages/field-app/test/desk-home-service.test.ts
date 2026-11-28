// @vitest-environment node
// WO-4 (2026-11-27) — WHERE AN OBJECT LIVES, named and lent. The window names a home's desktop from the roster by the
// STABLE id each desktop's slice says (`DeviceInfo.localDeviceId`): its name, read live, and whether the roster says it
// is offline; a desktop the roster does not name is "Another desktop" (DESIGN.md §9). The desk lends kinds where their
// objects live under the SDK's `DESK_HOMES` (the R10 door): whether this desktop runs one, where it lives when not, and
// the props it keeps on its own desktop, read and written there alone. The desk's hold picks up no object that lives
// elsewhere. Real engines and documents; each desktop's fieldd a fake of its doors.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Entity, selectedEntities } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deskHold } from "../src/field/desk/desk-layer";
import {
  ANOTHER_DESKTOP,
  createHomeRoster,
  desktopOf,
  followRoster,
} from "../src/field/desk/homes/home-roster";
import { deskHomesService, livesHereOf } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
  type Desktop,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
} from "./desk-homes-fixture";

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../../contracts/fixtures", name), "utf8"),
  ) as Record<string, unknown>;
/** The roster's row of a desktop whose slice says its stable id (the contracts' fixture). */
const HOME_ROW = fixture("device-info.home.json");
const STABLE = HOME_ROW["localDeviceId"] as string;
const row = (localDeviceId: string, name: string, online = true) => ({
  ...HOME_ROW,
  deviceId: `node-${name}`,
  localDeviceId,
  name,
  online,
});

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

describe("the desktop a home names, as the roster gives it (WO-4)", () => {
  it("names it by the stable id its slice says: the roster's row, read as the contracts' fixture carries it (EL9)", () => {
    const roster = createHomeRoster();
    roster.take([HOME_ROW]);
    expect(roster.ready()).toBe(true);
    expect(desktopOf(roster, STABLE)).toEqual({ device: STABLE, name: "Studio Mac", online: true });
  });

  it("says offline only while the roster says it, and names a desktop it does not hold Another desktop", () => {
    const roster = createHomeRoster();
    roster.take([row("local-mini", "Mac mini", false), fixture("device-info.valid.json")]);
    expect(desktopOf(roster, "local-mini")).toEqual({
      device: "local-mini",
      name: "Mac mini",
      online: false,
    });
    // a row whose slice says no stable id (an older build) names nothing by it; an id the roster lacks is not said offline
    expect(desktopOf(roster, "local-gone")).toEqual({
      device: "local-gone",
      name: ANOTHER_DESKTOP,
      online: true,
    });
    expect(ANOTHER_DESKTOP).toBe("Another desktop");
    // nothing answered yet: no desktop is named
    expect(desktopOf(createHomeRoster(), STABLE).name).toBe(ANOTHER_DESKTOP);
  });

  it("follows fieldd's whole lists, the snapshot first and each change after it, so a rename shows", async () => {
    const roster = createHomeRoster();
    let push: ((payload: unknown, kind: "snapshot" | "delta") => void) | undefined;
    const client = {
      subscribe: vi.fn(async (_method: string, _params: unknown, on: typeof push) => {
        push = on;
        return { snapshot: [row(STABLE, "Studio Mac")], unsubscribe: vi.fn() };
      }),
    };
    const told = vi.fn();
    offs.push(roster.subscribe(told));
    offs.push(followRoster(client as never, roster));
    await microtasks();
    expect(client.subscribe.mock.calls[0]?.[0]).toBe("device.subscribe");
    expect(desktopOf(roster, STABLE).name).toBe("Studio Mac");
    push?.([row(STABLE, "Studio")], "delta");
    expect(desktopOf(roster, STABLE).name).toBe("Studio");
    expect(told).toHaveBeenCalled();
  });
});

describe("the roster across a dropped subscription (WO mend A, 2026-11-28, A5)", () => {
  it("takes a reconnect's fresh snapshot, and asks again once the client reconnects after its subscription ended", async () => {
    const roster = createHomeRoster();
    let push: ((payload: unknown, kind: "snapshot" | "delta") => void) | undefined;
    let ended: (() => void) | undefined;
    const statuses = new Set<() => void>();
    const client = {
      status: "ready",
      onStatusChange: (fn: () => void) => {
        statuses.add(fn);
        return () => statuses.delete(fn);
      },
      subscribe: vi.fn(
        async (
          _method: string,
          _params: unknown,
          on: typeof push,
          opts?: { onEnded?: () => void },
        ) => {
          push = on;
          ended = opts?.onEnded;
          return { snapshot: [row(STABLE, "Studio Mac")], unsubscribe: vi.fn() };
        },
      ),
    };
    offs.push(followRoster(client as never, roster));
    await microtasks();
    push?.([row(STABLE, "Studio")], "snapshot");
    expect(desktopOf(roster, STABLE).name).toBe("Studio");
    // the replay was refused for good: nothing is named, and the next reconnect asks again
    ended?.();
    expect(roster.ready()).toBe(false);
    for (const fn of [...statuses]) fn();
    await microtasks();
    expect(client.subscribe).toHaveBeenCalledTimes(2);
    expect(desktopOf(roster, STABLE).name).toBe("Studio Mac");
  });
});

describe("the roster in the client's own order (WO mend A2, 2026-11-28, R8)", () => {
  it("asks again at once when its subscription ends right after the client said it is connected again", async () => {
    const roster = createHomeRoster();
    let ended: (() => void) | undefined;
    const statuses = new Set<() => void>();
    const client = {
      status: "ready",
      onStatusChange: (fn: () => void) => {
        statuses.add(fn);
        return () => statuses.delete(fn);
      },
      subscribe: vi.fn(
        async (_m: string, _p: unknown, _on: unknown, opts?: { onEnded?: () => void }) => {
          ended = opts?.onEnded;
          return { snapshot: [row(STABLE, "Studio Mac")], unsubscribe: vi.fn() };
        },
      ),
    };
    offs.push(followRoster(client as never, roster));
    await microtasks();
    // the socket drops and comes back: ready is said first, then the replay is refused and the subscription ends
    for (const fn of [...statuses]) fn();
    ended?.();
    await microtasks();
    expect(client.subscribe).toHaveBeenCalledTimes(2);
    expect(desktopOf(roster, STABLE).name).toBe("Studio Mac");
  });
});

describe("where objects live, as the desk lends it to kinds (WO-4, DESK_HOMES)", () => {
  /** A made A's pane (it lives on A); B shows the board. The roster names A "Studio Mac". */
  async function board() {
    const a = desktop("a");
    const b = desktop("b", a.session.exportEnvelope(1));
    opened.push(a, b);
    const net = link([a, b]);
    a.start();
    b.start();
    await net.settleDown();
    iceMakes(a, PANE);
    iceMakes(a, NOTE_TYPE, {}, { x: 900, y: 40 });
    await net.settleDown();
    const [pane] = keysOf(a, PANE);
    const [note] = keysOf(a, NOTE_TYPE);
    if (pane === undefined || note === undefined) throw new Error("nothing made");
    const roster = createHomeRoster();
    roster.take([row("local-a", "Studio Mac"), row("local-b", "Mac mini")]);
    return { a, b, net, pane, note, roster };
  }

  it("says whether this desktop runs an object: a where-made one where it lives, not elsewhere; any other kind everywhere", async () => {
    const { a, b, pane, note, roster } = await board();
    offs.push(publishHomes(b.homes));
    const onB = deskHomesService(b.ce, roster);
    expect(onB.livesHere(pane)).toBe(false);
    expect(onB.livesHere(note)).toBe(true);
    offs.push(publishHomes(a.homes));
    const onA = deskHomesService(a.ce, roster);
    expect(onA.livesHere(pane)).toBe(true);
    expect(onA.livesHere(note)).toBe(true);
  });

  it("names where it lives as the roster gives it, and nothing for a kind that lives everywhere", async () => {
    const { b, pane, note, roster } = await board();
    offs.push(publishHomes(b.homes));
    const onB = deskHomesService(b.ce, roster);
    expect(onB.homeOf(pane)).toEqual({ device: "local-a", name: "Studio Mac", online: true });
    expect(onB.homeOf(note)).toBeNull();
    roster.take([row("local-b", "Mac mini")]);
    expect(onB.homeOf(pane)).toEqual({ device: "local-a", name: ANOTHER_DESKTOP, online: true });
  });

  it("reads and writes the props an object keeps where it lives, and refuses elsewhere, writing nothing", async () => {
    const { a, b, pane, roster } = await board();
    offs.push(publishHomes(a.homes));
    const onA = deskHomesService(a.ce, roster);
    expect(onA.homeProps(pane)).toEqual({});
    await onA.setHomeProps(pane, { url: "https://example.com/a" });
    await microtasks();
    expect(onA.homeProps(pane)).toEqual({ url: "https://example.com/a" });
    expect(a.store.sets.at(-1)).toEqual({
      docId: "doc-homes",
      key: pane,
      patch: { url: "https://example.com/a" },
    });
    offs.push(publishHomes(b.homes));
    const onB = deskHomesService(b.ce, roster);
    expect(onB.homeProps(pane)).toBeUndefined();
    await expect(onB.setHomeProps(pane, { url: "https://example.com/b" })).rejects.toThrow(
      /does not live on this desktop/,
    );
    expect(b.store.sets).toEqual([]);
  });

  it("tells a kind when its desktop's name, the props it keeps, or the desk's homes change", async () => {
    const { a, pane, roster } = await board();
    const onA = deskHomesService(a.ce, roster);
    const told = vi.fn();
    offs.push(onA.subscribe(told));
    offs.push(publishHomes(a.homes));
    expect(told).toHaveBeenCalledTimes(1);
    roster.take([row("local-a", "Studio")]);
    expect(told).toHaveBeenCalledTimes(2);
    await onA.setHomeProps(pane, { url: "https://example.com/a" });
    await microtasks();
    expect(told.mock.calls.length).toBeGreaterThan(2);
  });

  it("the desk's hold picks up no object that lives elsewhere; where it lives, it picks it up", async () => {
    const { a, b, pane, roster } = await board();
    /** `desk`'s hold, asking the desk's homes, with the pane selected; core's open stood in for (no canvas here) */
    let clock = 100;
    const holdOn = (d: Desktop) => {
      offs.push(publishHomes(d.homes));
      const homes = deskHomesService(d.ce, roster);
      const e = d.entity(pane) as Entity;
      // a frame first, as a press lands in one (ICE takes no selection over an import's unread diagnostics)
      clock += 16;
      d.ce.step(clock);
      d.ce.ops.setSelection([e]);
      expect(selectedEntities(d.ce.world)).toEqual([e]);
      const open = vi.spyOn(d.ce.ops, "open").mockImplementation(() => {});
      return { e, open, hold: deskHold(d.ce, { livesHere: livesHereOf(d.ce, homes) }) };
    };
    const onB = holdOn(b);
    expect(onB.hold.pickUp(onB.e)).toBe(false);
    expect(onB.open).not.toHaveBeenCalled();
    const onA = holdOn(a);
    expect(onA.hold.pickUp(onA.e)).toBe(true);
    expect(onA.open).toHaveBeenCalledWith(onA.e);
  });
});
