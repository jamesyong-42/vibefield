// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  AT_WORK_SHADER_TOKENS,
  atWorkShaderColours,
} from "../src/field/desk/at-work/at-work-shader";
import { colourOf } from "../src/frame/cards/press/press-colours";

// A TOKEN'S COLOUR AS THE ROOT SPELLS IT (GP-6f, 2026-12-04). The press and the desk's at-work marks read their
// colours off the root's tokens as text (`rootToken`: an unregistered custom property answers as written). The text is
// the STYLESHEET's, and the built app's stylesheet is minified: the minifier writes a colour its shortest way, so
// `rgb(0 0 0 / 12%)` in tokens.css is `#0000001f` in every built renderer. The reader knew three- and six-digit hex
// and the rgb function alone, so in every built app the marks' cut read as "not a colour", the marks found their
// tokens unspelled, and they stood in their DOM form for good (the canvas smoke's AT WORK rows, red at main since
// 2026-11-30). In development the stylesheet is as written, which is why it only ever showed in a build.

describe("a token's colour, in every spelling a stylesheet may hold it in", () => {
  it("reads hex of three and six digits, opaque", () => {
    expect(colourOf("#fff")).toEqual({ rgb: [255, 255, 255], alpha: 1 });
    expect(colourOf("#16171b")).toEqual({ rgb: [22, 23, 27], alpha: 1 });
  });

  it("reads hex of four and eight digits, the last its alpha: what a minifier writes for a colour with one", () => {
    expect(colourOf("#0000001f")).toEqual({ rgb: [0, 0, 0], alpha: 31 / 255 });
    expect(colourOf("#0002")).toEqual({ rgb: [0, 0, 0], alpha: 34 / 255 });
    expect(colourOf("#FFFFFFFF")).toEqual({ rgb: [255, 255, 255], alpha: 1 });
  });

  it("reads the rgb function as tokens.css writes it, with its alpha in percent", () => {
    expect(colourOf("rgb(0 0 0 / 12%)")).toEqual({ rgb: [0, 0, 0], alpha: 0.12 });
    expect(colourOf("rgb(22 23 27)")).toEqual({ rgb: [22, 23, 27], alpha: 1 });
  });

  it("refuses what is no colour it knows: a name, a wrong count of digits, a channel past 255", () => {
    for (const value of ["", "white", "#ff", "#fffff", "#fffffff", "#ggg", "rgb(256 0 0)"])
      expect(colourOf(value), value).toBeNull();
  });
});

describe("the at-work marks' colours, read off a built app's root", () => {
  // tokens.css's five, as the built stylesheet holds them (the minifier's spellings)
  const BUILT: Record<string, string> = {
    [AT_WORK_SHADER_TOKENS.print]: "#16171b",
    [AT_WORK_SHADER_TOKENS.cast]: "#0e1a0a",
    [AT_WORK_SHADER_TOKENS.castNight]: "#050509",
    [AT_WORK_SHADER_TOKENS.paper]: "#fff",
    [AT_WORK_SHADER_TOKENS.cut]: "#0000001f",
  };

  it("are spelled: the pass draws, and the cut's alpha is the stylesheet's", () => {
    const colours = atWorkShaderColours((name) => BUILT[name] ?? "");
    expect(colours).not.toBeNull();
    expect(colours?.paper).toEqual([1, 1, 1]);
    expect(colours?.cut).toEqual({ rgb: [0, 0, 0], alpha: 31 / 255 });
  });

  it("are the same colours as the stylesheet's own spelling gives, the cut's alpha to the minifier's one step", () => {
    const written = atWorkShaderColours(
      (name) => ({ ...BUILT, [AT_WORK_SHADER_TOKENS.cut]: "rgb(0 0 0 / 12%)" })[name] ?? "",
    );
    const built = atWorkShaderColours((name) => BUILT[name] ?? "");
    expect(built?.print).toEqual(written?.print);
    expect(Math.abs((built?.cut.alpha ?? 0) - (written?.cut.alpha ?? 1))).toBeLessThan(1 / 255);
  });

  it("are not spelled where a token is missing: the DOM form stands", () => {
    expect(
      atWorkShaderColours((name) =>
        name === AT_WORK_SHADER_TOKENS.cut ? "" : (BUILT[name] ?? ""),
      ),
    ).toBeNull();
  });
});
