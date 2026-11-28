// @vitest-environment node
// WO mend B3, the words (2026-11-28) — what a refused value of what stays says, and to whom. Each refusal says its own
// fact: a value past its manifest's bound names the prop and the bound, a prop the kind does not declare keeps its own
// sentence, a value the kind's schema does not take says so. Every log line says what happened, a run's custody read
// as "cannot tell" too. And no thrown or logged text names a lane's label or an item: a message names the fact.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Entity } from "@vibecook/ice";
import { createServices } from "@vibecook/ice/desk/kit";
import { DESK_HOMES, type KindHost } from "@vibefield/plugin-sdk/desk";
import { afterEach, describe, expect, it } from "vitest";
import { createDeskApplier, declaredProps } from "../src/field/desk/agent/applier";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { deskScopeLent } from "../src/field/desk/desk-layer";
import { keptAsDeclared, propsHere } from "../src/field/desk/homes/home-props";
import { deskHomesService } from "../src/field/desk/homes/home-service";
import { publishHomes } from "../src/field/desk/homes/homes";
import { getRendererLogger, type RendererLogger, setRendererLogger } from "../src/logging";
import { kindHostFor } from "../src/plugin-host/kind-homes";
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
const was = getRendererLogger();
let warned: { event: string; message: string; attrs: unknown }[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  for (const d of opened.splice(0)) d.dispose();
  setRendererLogger(was);
});

/** a made a pane; its homes the mounted desk's; the renderer's log kept */
async function board() {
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
  warned = [];
  const logger: RendererLogger = {
    ...was,
    child: () => logger,
    warn: (event, message, attrs) => void warned.push({ event, message, attrs }),
  };
  setRendererLogger(logger);
  const services = createServices([...deskScopeLent(a.ce, deskHomesService(a.ce))], "desk");
  const view = kindHostFor(
    { pass: () => undefined, use: (k) => services.use(k) } as KindHost,
    PANE,
  ).use?.(DESK_HOMES);
  if (view === undefined) throw new Error("the pane was handed no homes");
  return { a, pane, view };
}

/** the engine of the desktop the last `board()` made */
const desktopCe = () => {
  const last = opened.at(-1);
  if (last === undefined) throw new Error("no desktop");
  return last.ce;
};

const rejectionOf = (p: Promise<void>): Promise<string> =>
  p.then(
    () => "kept",
    (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)),
  );

const LONG = `https://accounts.example.com/o/saml2?SAMLRequest=${"x".repeat(2100)}`;

describe("a refused value of what stays says its own fact (WO mend B3, the words)", () => {
  it("a page's own move past the bound: the prop and its bound, and a log line that says so", async () => {
    const { pane, view } = await board();
    expect(await rejectionOf(view.setHomeProps(pane, { url: LONG }))).toBe(
      "url is past its bound of 2048 characters",
    );
    expect(warned).toContainEqual({
      event: "renderer.desk.home_prop_past_bound",
      message: "A prop that stays is past its manifest's bound and was not kept",
      attrs: { type: PANE, prop: "url", max: 2048 },
    });
    expect(warned).toContainEqual({
      event: "renderer.desk.kind_keep_refused",
      message: "A kind's write of what stays was refused",
      attrs: { type: PANE, why: "past-bound", props: ["url"] },
    });
    expect(JSON.stringify(warned)).not.toContain("SAMLRequest");
  });

  it("a prop the kind does not declare keeps its own sentence", async () => {
    const { pane, view } = await board();
    expect(await rejectionOf(view.setHomeProps(pane, { invented: 1 }))).toBe(
      "not props this kind keeps on its desktop: invented",
    );
    expect(warned).toContainEqual(
      expect.objectContaining({
        event: "renderer.desk.kind_keep_refused",
        attrs: { type: PANE, why: "undeclared", props: ["invented"] },
      }),
    );
  });

  it("a value its schema does not take says so", async () => {
    const { pane, view } = await board();
    expect(await rejectionOf(view.setHomeProps(pane, { muted: "loud" }))).toBe(
      "not values the kind's schema takes: muted",
    );
    expect(warned).toContainEqual(
      expect.objectContaining({
        event: "renderer.desk.kind_keep_refused",
        attrs: { type: PANE, why: "refused", props: ["muted"] },
      }),
    );
  });

  it("a run's custody kept past its schema is said as cannot tell, never as its default", async () => {
    const { a, pane } = await board();
    await a.homes.keep(pane, { agentRun: 42 });
    await microtasks();
    const e = a.entity(pane) as Entity;
    expect(propsHere(a.ce, e, declaredProps(a.ce, e))["agentRun"]).toBeNull();
    expect(warned).toContainEqual({
      event: "renderer.desk.home_prop_custody_unknown",
      message:
        "A run's custody kept on this desktop failed its kind's schema; it reads as cannot tell",
      attrs: { type: PANE, prop: "agentRun" },
    });
    expect(warned.some((w) => w.message.includes("reads as its default"))).toBe(false);
  });

  it("a run's address kept past its bound is said as cannot tell, with the bound", async () => {
    await board();
    expect(keptAsDeclared(desktopCe(), PANE, { runAddress: LONG })).toEqual({ runAddress: null });
    expect(warned).toContainEqual({
      event: "renderer.desk.home_prop_custody_unknown",
      message:
        "A run's custody kept on this desktop is past its manifest's bound; it reads as cannot tell",
      attrs: { type: PANE, prop: "runAddress", max: 2048 },
    });
    expect(JSON.stringify(warned)).not.toContain("SAMLRequest");
  });

  it("a kept name the kind does not keep is said as not read, never as a schema's failure", async () => {
    await board();
    expect(keptAsDeclared(desktopCe(), PANE, { invented: 1 })).toEqual({});
    expect(warned).toContainEqual({
      event: "renderer.desk.home_prop_undeclared",
      message: "A prop kept on this desktop is not one its kind keeps there; it is not read",
      attrs: { type: PANE, prop: "invented" },
    });
    expect(warned.some((w) => w.message.includes("failed its kind's schema"))).toBe(false);
  });

  it("an agent is told the prop and its bound", async () => {
    const { a, pane } = await board();
    const applier = createDeskApplier(
      {
        engine: a.ce,
        handle: {} as never,
        generation: 1,
        mount: 0,
        theme: "light",
        docId: DOC,
      } as MountedDesk,
      {
        halves: () =>
          ({
            summary: () => ({}),
            act: {
              go: (api: { setProps(p: Record<string, unknown>): void }) => {
                api.setProps({ url: LONG });
                return undefined;
              },
            },
          }) as never,
        handOn: () => false,
        onCanvas: () => false,
      },
    );
    a.ce.step(16);
    // WO mend B3 (U3 again): a new value, an act's; a put-back from this desktop's own store is never held to the bound
    const acted = applier.apply({
      intent: "w-1",
      run: "run-1",
      handle: "claude·2",
      expiresAt: Number.MAX_SAFE_INTEGER,
      op: "act",
      key: pane,
      tool: "go",
      doing: "opening a page",
      input: {},
    } as never);
    expect(acted).toMatchObject({ ok: false, fact: "failed" });
    expect((acted as { text: string }).text).toBe(
      "The desk refused it: url is past its bound of 2048 characters.",
    );
  });
});

describe("no thrown or logged text names a lane's label or an item (WO mend B3, the words)", () => {
  it("in field-app's, fieldd's and the plugins' sources, no string names one", () => {
    const LABEL = /["'`][^"'`\n]*\b(?:WO(?:-\d+| mend [A-Z]\d*)|PI-\d+|EY-\d+|BP-\d+|OM-\d+)\b/;
    const repo = join(import.meta.dirname, "../../..");
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name))
          readFileSync(path, "utf8")
            .split("\n")
            .forEach((line, i) => {
              const code = line.trimStart();
              if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
              if (LABEL.test(line)) found.push(`${path.slice(repo.length + 1)}:${i + 1}`);
            });
      }
    };
    const plugins = join(repo, "plugins");
    const roots = [
      join(repo, "packages/field-app/src"),
      join(repo, "packages/fieldd/src"),
      ...readdirSync(plugins).map((name) => join(plugins, name, "src")),
    ];
    for (const root of roots)
      if (statSync(root, { throwIfNoEntry: false })?.isDirectory()) walk(root);
    expect(roots.length).toBeGreaterThan(2);
    expect(found).toEqual([]);
  });
});
