// @vitest-environment node
// WO mend A, 2026-11-28 (A1) — a pre-homes pane's claim races on two desktops, and the
// desktop that stands FIRST moves (its store's write, then the board's clear), then the claims merge. Whichever desktop
// stood first and whichever claim wins, the pane's address is kept somewhere: a late loser that moved never drops the
// only copy, and a winner whose move reads a board another desktop's move cleared never keeps the defaults as moved.
import type { Entity } from "@vibecook/ice";
import { describe, expect, it } from "vitest";
import { moveStays } from "../src/field/desk/homes/home-move";
import {
  cellOf,
  type Desktop,
  DOC,
  desktop,
  link,
  microtasks,
  PANE,
  WHERE_MADE,
} from "./desk-homes-fixture";

const SECRET = "https://mail.example.com/inbox?account=7";

async function scenario(firstName: "a" | "b") {
  const move = (d: Desktop, key: string) =>
    void moveStays({ engine: d.ce, docId: DOC, key, door: d.store.door, whereMade: WHERE_MADE });
  const a = desktop("a", undefined, { onStood: (d, key) => move(d, key) });
  const widget = a.ce.catalog.widget(PANE);
  if (widget === undefined) throw new Error("no pane");
  const made = a.ce.ops.spawnWidget(PANE, {
    x: 40,
    y: 40,
    w: widget.defaultSize.w,
    h: widget.defaultSize.h,
    props: { url: SECRET },
    undoable: false,
  }) as Entity;
  const key = a.keyOf(made);
  await microtasks();
  const b = desktop("b", a.session.exportEnvelope(1), { onStood: (d, k) => move(d, k) });
  const net = link([a, b]);
  const pre = { a: cellOf(a, key, "page")["url"], b: cellOf(b, key, "page")["url"] };
  net.disconnect();
  a.start();
  b.start();
  await microtasks();
  const claimed = { a: a.homeOf(key), b: b.homeOf(key) };
  const first = firstName === "a" ? a : b;
  const second = first === a ? b : a;
  first.settles.standAll();
  for (let i = 0; i < 4; i += 1) await microtasks();
  const firstAfterMove = {
    kept: first.store.entries.get(key)?.props["url"],
    board: cellOf(first, key, "page")["url"],
  };
  net.connect();
  await net.settleDown();
  const winner = a.homeOf(key)?.device;
  const winnerOnB = b.homeOf(key)?.device;
  second.settles.standAll();
  await net.settleDown();
  for (let i = 0; i < 4; i += 1) await microtasks();
  const out = {
    firstStander: first.device,
    pre,
    claimed: { a: claimed.a?.device, b: claimed.b?.device },
    firstAfterMove,
    winner,
    winnerOnB,
    stood: { a: a.stood, b: b.stood },
    lost: { a: a.lost, b: b.lost },
    states: { a: a.homes.stateOf(key), b: b.homes.stateOf(key) },
    keptUrl: {
      a: a.store.entries.get(key)?.props["url"],
      b: b.store.entries.get(key)?.props["url"],
    },
    boardUrl: { a: cellOf(a, key, "page")["url"], b: cellOf(b, key, "page")["url"] },
    secretSurvives:
      a.store.entries.get(key)?.props["url"] === SECRET ||
      b.store.entries.get(key)?.props["url"] === SECRET,
  };
  a.dispose();
  b.dispose();
  return out;
}

describe("a claim that stood first and lost late (WO mend A, A1)", () => {
  it("keeps the pane's address somewhere, in either order", async () => {
    const runs = [];
    for (let i = 0; i < 4; i += 1) {
      runs.push(await scenario("a"));
      runs.push(await scenario("b"));
    }
    expect(runs.every((r) => r.secretSurvives)).toBe(true);
  });
});
