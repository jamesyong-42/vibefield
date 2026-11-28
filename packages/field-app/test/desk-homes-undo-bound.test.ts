// @vitest-environment node
// WO mend B3, U3 again (2026-11-28) — THE BOUND HOLDS ON NEW VALUES ALONE. The manifest's `maxLength` is held on a value
// that is new: a kind's write, an agent's place, an agent's act (a pane is placed by the pages room alone, under contracts'
// PAGES_PANE_URL_MAX, so its act stands for the agent's new values here). It is never held on a value put back from what this
// desktop kept: an agent's undo of a remove, and of an act. So a pane whose kept address is past its bound (a page's
// own long move, kept before the bound was held) comes back whole when an agent's remove of it is undone, and an act's
// undo puts its address back. Its schema is still held on both, and a run's custody is held to its bound always: what a
// desktop keeps past it reads as "cannot tell", so no true put-back carries one.
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { createHomeRoster } from "../src/field/desk/homes/home-roster";
import { publishHomes } from "../src/field/desk/homes/homes";
import {
  type Desktop,
  DOC,
  desktop,
  iceMakes,
  keysOf,
  link,
  microtasks,
  PANE,
} from "./desk-homes-fixture";

const opened: Desktop[] = [];
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
});

const LONG = `https://accounts.example.com/o/saml2?SAMLRequest=${"x".repeat(2100)}`;
const SHORT = "https://example.com/after";
const WORDS_PAST = "The desk refused it: url is past its bound of 2048 characters.";

let serial = 0;
const intent = (rest: Record<string, unknown>) => {
  serial += 1;
  return {
    intent: `u-${serial}`,
    run: "run-1",
    handle: "claude·2",
    expiresAt: Number.MAX_SAFE_INTEGER,
    ...rest,
  } as never;
};

type Answer = {
  ok: boolean;
  fact?: string;
  text?: string;
  value?: unknown;
  inverse?: Record<string, unknown> & { props?: Record<string, unknown> };
};

/** a made a pane whose kept address is past its bound; an applier whose pane kind can move its page */
async function longPane() {
  const a = desktop("a");
  opened.push(a);
  const net = link([a]);
  a.start();
  await net.settleDown();
  iceMakes(a, PANE);
  await net.settleDown();
  offs.push(publishHomes(a.homes));
  const [pane] = keysOf(a, PANE);
  if (pane === undefined) throw new Error("no pane");
  await a.homes.keep(pane, { url: LONG });
  await microtasks();
  const applier = createDeskApplier(
    {
      engine: a.ce,
      handle: {},
      generation: 1,
      mount: 0,
      theme: "light",
      docId: DOC,
    } as unknown as MountedDesk,
    {
      halves: () =>
        ({
          summary: () => ({}),
          act: {
            go: (api: { setProps(p: Record<string, unknown>): void }, input: { url: string }) => {
              api.setProps({ url: input.url });
              return undefined;
            },
          },
        }) as never,
      handOn: () => false,
      onCanvas: () => false,
      roster: createHomeRoster(),
    },
  );
  a.ce.step(16);
  const apply = (rest: Record<string, unknown>): Answer => applier.apply(intent(rest)) as Answer;
  return { a, net, pane, apply };
}

describe("the bound holds on new values alone, never on what this desktop kept (WO mend B3, U3 again)", () => {
  it("an agent's undo of its remove of a pane whose kept address is past its bound brings it back whole", async () => {
    const { a, net, pane, apply } = await longPane();
    const removed = apply({ op: "remove", key: pane });
    expect(removed.ok).toBe(true);
    expect(String(removed.inverse?.props?.["url"]).length).toBe(LONG.length);
    a.ce.step(16);
    const undone = apply({ op: "undo", key: pane, inverse: removed.inverse });
    expect({ ok: undone.ok, fact: undone.fact }).toEqual({ ok: true, fact: undefined });
    await net.settleDown();
    await microtasks();
    const back = (undone.value as { key: string }).key;
    expect(a.homes.kept(back)?.props["url"]).toBe(LONG);
  });

  it("an agent's undo of its act puts the address it moved from back", async () => {
    const { a, pane, apply } = await longPane();
    const acted = apply({
      op: "act",
      key: pane,
      tool: "go",
      doing: "opening a page",
      input: { url: SHORT },
    });
    expect(acted.ok).toBe(true);
    await microtasks();
    expect(a.homes.kept(pane)?.props["url"]).toBe(SHORT);
    a.ce.step(16);
    const undone = apply({ op: "undo", key: pane, inverse: acted.inverse });
    expect({ ok: undone.ok, fact: undone.fact, text: undone.text }).toEqual({
      ok: true,
      fact: undefined,
      text: undefined,
    });
    await microtasks();
    expect(a.homes.kept(pane)?.props["url"]).toBe(LONG);
  });

  it("a new value is still held: an act past the bound is refused, in the bound's words", async () => {
    const { a, pane, apply } = await longPane();
    const acted = apply({
      op: "act",
      key: pane,
      tool: "go",
      doing: "opening a page",
      input: { url: `${LONG}y` },
    });
    expect({ ok: acted.ok, fact: acted.fact, text: acted.text }).toEqual({
      ok: false,
      fact: "failed",
      text: WORDS_PAST,
    });
    await microtasks();
    expect(a.homes.kept(pane)?.props["url"]).toBe(LONG);
  });

  it("a run's custody is held to its bound on a put-back too, and its schema on every value", async () => {
    const { pane, apply } = await longPane();
    const removed = apply({ op: "remove", key: pane });
    expect(removed.ok).toBe(true);
    const undoWith = (props: Record<string, unknown>) =>
      apply({
        op: "undo",
        key: pane,
        inverse: { ...removed.inverse, props: { ...removed.inverse?.props, ...props } },
      });
    expect(undoWith({ runAddress: LONG })).toMatchObject({
      ok: false,
      fact: "failed",
      text: "The desk refused it: runAddress is past its bound of 2048 characters.",
    });
    expect(undoWith({ muted: "loud" })).toMatchObject({
      ok: false,
      fact: "failed",
      text: "The desk refused it: not values the kind's schema takes: muted.",
    });
  });
});
