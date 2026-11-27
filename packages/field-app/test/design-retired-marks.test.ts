import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Track HR, 2026-11-27 (SEAMS S21's rule for DESIGN.md): a sentence of today's code that a slice retires is marked
// in place, "Retires with HR-Vn", and goes from DESIGN.md once its code is gone from the line. Nothing held that
// rule: the slices HR-V3 and HR-V4 landed, their code words went, and DESIGN.md still stated them (the History
// pane's "Continue without history", the phone's old empty note). This holds the two sides together: a mark whose
// slice has landed is gone, the retired sentences are gone with it, and a mark whose code still stands keeps its
// sentence until that code goes.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const design = readFileSync(join(ROOT, "DESIGN.md"), "utf8");
/** DESIGN.md with its line breaks and indents as single spaces, so a sentence wrapped across lines is found. */
const flat = design.replace(/\s+/g, " ");

describe("DESIGN.md: what retired goes (S21)", () => {
  it("keeps no mark of a slice whose code has landed (HR-V3, HR-V4, HR-V5)", () => {
    const marked = ["HR-V3", "HR-V4", "HR-V5"].filter((slice) =>
      new RegExp(`Retires with ${slice}\\b`, "i").test(flat),
    );
    expect(marked).toEqual([]);
  });

  it("no longer states the sentences those slices retired", () => {
    const stated = [
      "Continue without history",
      "Every switch starts on",
      "Your desktops have recorded none.",
      "Choose whose history they keep on a desktop",
      "Grok has history on this Mac.",
      "An agent History reads stays on.",
      "Clear everything History read on this Mac?",
      '"Ready to browse"',
    ].filter((retired) => flat.includes(retired));
    expect(stated).toEqual([]);
  });

  it("keeps the phone's fold mark exactly while the kit's fold and its goldens stand (HR-V7)", () => {
    // the slice that retires the kit's fold deletes its goldens' test with it, in one commit
    const fold = existsSync(
      join(ROOT, "apps/ios/VibeFieldKit/Tests/FieldProductTests/ChatFlowGoldenTests.swift"),
    );
    const mark = /Retires with HR-V7\b[^*]*\* "folded by a port of the Mac's own fold/.test(flat);
    expect(mark).toBe(fold);
  });
});
