// @vitest-environment happy-dom
/**
 * HR-V3 (HR-D22, 2026-11-26) — the kit's `UiTick`: the control a pane that only asks chooses with, never a switch
 * (DESIGN.md §8 "The tick"). Two shapes, one look: round 22 for a row's choice, a box 18 with corners 6 for a choice
 * inside a question. Held here: the anatomy a checkbox has for assistive tech, the press, the decorative check at its
 * two sizes, and the numbers, read from DESIGN.md's paragraph and from the kit's rules so a change on either side
 * turns this red.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UiTick } from "@vibefield/design-kit/primitives";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path: string): string => readFileSync(join(REPO, path), "utf8");

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.restoreAllMocks();
});

function render(node: React.ReactElement): void {
  act(() => root?.render(node));
}

const tick = (): HTMLButtonElement => host?.querySelector("button") as HTMLButtonElement;
const glyph = (): SVGElement | null => tick().querySelector("svg");

describe("UiTick — anatomy", () => {
  it("is a checkbox that follows `checked` and is named by its label", () => {
    render(<UiTick checked={false} onChange={() => {}} label="Claude Code" />);
    expect(tick().getAttribute("role")).toBe("checkbox");
    expect(tick().getAttribute("aria-checked")).toBe("false");
    expect(tick().getAttribute("aria-label")).toBe("Claude Code");
    expect(tick().getAttribute("type")).toBe("button");
    render(<UiTick checked onChange={() => {}} label="Claude Code" />);
    expect(tick().getAttribute("aria-checked")).toBe("true");
  });

  it("is round by default and a box when asked", () => {
    render(<UiTick checked={false} onChange={() => {}} label="a" />);
    expect(tick().getAttribute("data-shape")).toBe("round");
    expect(tick().className).toContain("vf-ui-tick");
    render(<UiTick checked={false} onChange={() => {}} label="a" shape="box" />);
    expect(tick().getAttribute("data-shape")).toBe("box");
  });

  it("keeps a caller's class beside its own", () => {
    render(<UiTick checked={false} onChange={() => {}} label="a" className="mine" />);
    expect(tick().className).toBe("vf-ui-tick mine");
  });
});

describe("UiTick — the press", () => {
  it("calls onChange once with the opposite, from off and from on", () => {
    const onChange = vi.fn();
    render(<UiTick checked={false} onChange={onChange} label="a" />);
    act(() => tick().click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);
    render(<UiTick checked onChange={onChange} label="a" />);
    act(() => tick().click());
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("takes no press while it is disabled, in either shape", () => {
    const onChange = vi.fn();
    for (const shape of ["round", "box"] as const) {
      render(<UiTick checked={false} onChange={onChange} label="a" shape={shape} disabled />);
      expect(tick().disabled).toBe(true);
      act(() => tick().click());
    }
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("UiTick — the check", () => {
  it("is drawn only while on, decorative, at 13 in the round tick and 12 in the box", () => {
    render(<UiTick checked={false} onChange={() => {}} label="a" />);
    expect(glyph()).toBeNull();
    render(<UiTick checked onChange={() => {}} label="a" />);
    expect(glyph()?.getAttribute("aria-hidden")).toBe("true");
    expect(glyph()?.getAttribute("width")).toBe("13");
    expect(glyph()?.getAttribute("height")).toBe("13");
    render(<UiTick checked onChange={() => {}} label="a" shape="box" />);
    expect(glyph()?.getAttribute("aria-hidden")).toBe("true");
    expect(glyph()?.getAttribute("width")).toBe("12");
    expect(glyph()?.getAttribute("height")).toBe("12");
    render(<UiTick checked={false} onChange={() => {}} label="a" shape="box" />);
    expect(glyph()).toBeNull();
  });
});

/* ── the numbers are DESIGN.md's ─────────────────────────────────────────── */

const paragraph = (): string => {
  const design = read("DESIGN.md");
  const from = design.indexOf("**The tick**");
  if (from < 0) throw new Error("no 'The tick' paragraph in DESIGN.md");
  const end = design.indexOf("*Retires with HR-V3", from);
  return design.slice(from, end < 0 ? from + 2500 : end).replace(/\s+/g, " ");
};

const CSS = read("packages/design-kit/src/primitives.css").replace(/\/\*[\s\S]*?\*\//g, "");
/** the declarations of the rule whose selector is exactly `selector` */
const rule = (selector: string): string => {
  const escaped = selector.replace(/[.[\]"=()*+?^$|\\]/g, "\\$&");
  const found = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(CSS);
  if (found?.[1] === undefined) throw new Error(`no ${selector} rule in primitives.css`);
  return found[1];
};

describe("UiTick — the numbers are DESIGN.md's", () => {
  it("DESIGN.md says round 22, a box 18 with corners 6, the ring, the fill and the glyph's sizes", () => {
    const text = paragraph();
    expect(text).toContain("**Round, 22**");
    expect(text).toContain("**a box, 18, with corners 6**");
    expect(text).toContain(
      "a ring of 1.5 in the strong hairline (`--vf-hairline-strong`) drawn inside",
    );
    expect(text).toContain("the foreground's fill (`--vf-foreground`), no ring");
    expect(text).toContain("`check` glyph (§13) in the inverse ink (`--vf-foreground-inverse`)");
    expect(text).toContain("**13** in the round tick and **12** in the box");
  });

  it("the kit's rules say the same", () => {
    const round = rule(".vf-ui-tick");
    expect(round).toMatch(/width:\s*22px/);
    expect(round).toMatch(/height:\s*22px/);
    expect(round).toMatch(/border-radius:\s*50%/);
    expect(round).toMatch(/background:\s*transparent/);
    expect(round).toMatch(/box-shadow:\s*inset 0 0 0 1\.5px var\(--vf-hairline-strong\)/);
    expect(round).toMatch(/color:\s*var\(--vf-foreground-inverse\)/);
    expect(round).not.toMatch(/transition/);

    const box = rule('.vf-ui-tick[data-shape="box"]');
    expect(box).toMatch(/width:\s*18px/);
    expect(box).toMatch(/height:\s*18px/);
    expect(box).toMatch(/border-radius:\s*6px/);

    const on = rule('.vf-ui-tick[aria-checked="true"]');
    expect(on).toMatch(/background:\s*var\(--vf-foreground\)/);
    expect(on).toMatch(/box-shadow:\s*none/);
  });

  it("owns no hex literal and no new colour token, and joins the kit's focus and off rules", () => {
    // every rule body the tick's selectors open, not its selector lines (HR-V3, mend of 2026-11-27)
    const bodies = [...CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter((m) => (m[1] ?? "").includes(".vf-ui-tick"))
      .map((m) => m[2] ?? "");
    expect(bodies.length).toBeGreaterThanOrEqual(5);
    const own = bodies.join("\n");
    expect(own).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch|color-mix)\(/i);
    // the kit's own tokens alone; `--vf-select` is the shared focus rule's
    expect([...new Set([...own.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))].sort()).toEqual([
      "--vf-foreground",
      "--vf-foreground-inverse",
      "--vf-hairline-strong",
      "--vf-select",
    ]);
    const block = (selector: string): string => {
      const found = new RegExp(
        `(?:^|\\n)([^{}]*${selector.replace(/[.:]/g, "\\$&")}[^{}]*) \\{`,
      ).exec(CSS);
      if (found?.[1] === undefined) throw new Error(`no rule lists ${selector}`);
      return found[1];
    };
    expect(block(".vf-ui-tick:focus-visible")).toContain(".vf-ui-switch:focus-visible");
    expect(block(".vf-ui-tick:disabled")).toContain(".vf-ui-switch:disabled");
  });
});
