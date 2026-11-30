/**
 * smoke:godview's Jump to rung (P3; testing/jump-rungs.ts), its first step: History, the SEEDED session chosen.
 * prf-9's mend (2026-11-30; HR-D1): every session run in VibeField is taken in, so the seed's project also holds this
 * smoke's own runs (the typed rows and the launch run in the seed's work folder), newest first, one of them still live
 * in a pane. The rung chose the project's first row, a live run whose act is Jump to, and waited 30 s for Resume
 * (row 23, prf-9-godview-3). It now asks fieldd's index for the seed's id and chooses that row
 * (`chooseSession`, its text run here over a room as the room draws its rows: `data-motion-key` = rosetta's id).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { chooseSession } from "../src/testing/jump-rungs";

const rung = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "testing", "jump-rungs.ts"),
  "utf8",
);

/** One row of the room: its classes, its attributes, its covering button's presses. */
interface Row {
  classes: Set<string>;
  readonly attributes: Readonly<Record<string, string>>;
  presses: number;
}

const row = (kind: "session" | "project", key: string, selected = false): Row => ({
  classes: new Set([`ah-${kind}-list-item`, ...(selected ? ["is-selected"] : [])]),
  attributes: { "data-motion-key": key },
  presses: 0,
});

/** The element the page's text is handed for a row: its class list, its covering button, nothing else. */
const elementOf = (of: Row) => ({
  classList: { contains: (name: string) => of.classes.has(name) },
  querySelector: (selector: string) =>
    selector.endsWith("__hit") ? { click: () => (of.presses += 1) } : null,
  click: () => (of.presses += 1),
});

/** A document holding History's room over `rows`, in their order (newest session first, as the room draws them). */
function documentOf(rows: Row[]) {
  const matches = (each: Row, selector: string): boolean => {
    const keyed = /^\.ah-session-list-item\[data-motion-key="([^"]+)"\]$/u.exec(selector);
    if (keyed !== null)
      return (
        each.classes.has("ah-session-list-item") && each.attributes["data-motion-key"] === keyed[1]
      );
    if (selector === ".ah-session-list-item" || selector === ".ah-project-list-item")
      return each.classes.has(selector.slice(1));
    return false;
  };
  const room = {
    querySelector: (selector: string) => {
      const found = rows.find((each) => matches(each, selector));
      return found === undefined ? null : elementOf(found);
    },
  };
  return {
    querySelector: (selector: string) =>
      selector === '[data-cover-view="history"] .vf-history .ah-frame' ? room : null,
  };
}

/** The rung's evaluation of `chooseSession(id)` over `rows`. */
const choose = (id: string, rows: Row[]): string =>
  new Function("document", `return ${chooseSession(id)};`)(documentOf(rows));

describe("Jump to's rung chooses the seeded session's own row (prf-9's mend; HR-D1)", () => {
  it("passes over the newer runs of the seed's project, a live one chosen among them, and chooses the seed", () => {
    const live = row("session", "s-launch", true);
    const quit = row("session", "s-typed");
    const seed = row("session", "s-seed");
    const rows = [row("project", "p-work", true), live, quit, seed];
    expect(choose("s-seed", rows)).toBe("session");
    expect(seed.presses).toBe(1);
    expect(live.presses + quit.presses).toBe(0);
    // the press chose it: the room marks it, and the rung reads it chosen
    live.classes.delete("is-selected");
    seed.classes.add("is-selected");
    expect(choose("s-seed", rows)).toBe("chosen");
  });

  it("never reads another chosen row as the seed's", () => {
    const rows = [row("project", "p-work", true), row("session", "s-launch", true)];
    expect(choose("s-seed", rows)).toBe("rows, not the seed's");
  });

  it("chooses the project again when no session row stands (a later row moved the room)", () => {
    const project = row("project", "p-work");
    expect(choose("s-seed", [project])).toBe("project");
    expect(project.presses).toBe(1);
  });

  it("asks fieldd's index for the seed's id before it chooses, and chooses by that id alone", () => {
    const asked = rung.indexOf(
      'opts.handle.client.request("index.sessions", { nativeSessionIds: [native] })',
    );
    const chosen = rung.indexOf("() => evaluate(chooseSession(seeded)),");
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(chosen).toBeGreaterThan(asked);
    // the first row of a project is no longer read as the seed's anywhere in the rung
    expect(rung).not.toContain('const session = room.querySelector(".ah-session-list-item");');
  });
});
