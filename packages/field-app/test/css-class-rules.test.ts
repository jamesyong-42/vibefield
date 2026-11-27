// @vitest-environment node

/** One class, one meaning (BP-S6, 2026-11-30).
 *
 * THE RULE. A class whose whole selector is that one class (`.name { … }`) is not given two plain top-level rules,
 * in one sheet or in two sheets of the same document, that give the SAME property DIFFERENT values. Such a pair is
 * a fight: the later rule wins everywhere the class is worn. BP-S6 wrote a settings list's item and a labelled input
 * under two names the Plugins popup already wore (`.vf-plugins-item`, `.vf-plugins-field`), each flex made grid, and
 * no row read the sheets.
 *
 * THE DOCUMENT. Every sheet under this package's `src` and under design-kit's `src` is one set: the product's
 * document loads them through the modules that import them, and the catalog's document mounts the shipping views
 * with their sheets beside its own. No plugin in the tree ships a sheet. electron-shell's sheets are not read here.
 *
 * THE LIST. The fights that stand are pinned below by class, with the sheets and the properties. A new fight is
 * red. One that is gone, or whose properties changed, is red until the list says so in the same commit.
 *
 * WHEN IT IS RED. Rename the new class. Do not extend the list, unless both rules are one owner's on purpose (a
 * state restated lower in its own sheet).
 *
 * ITS LIMIT. A second meaning that sets only properties the first does not set passes: reading the sheets alone
 * cannot tell one owner's second rule from a second owner's. */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ClassRule, classRules, type Fight, fights } from "./css-class-rules";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The document's sheets: a name for the page, and the folder read. */
const DOCUMENT: readonly (readonly [string, string])[] = [
  ["field-app", join(PACKAGE_ROOT, "src")],
  ["design-kit", join(PACKAGE_ROOT, "..", "design-kit", "src")],
];

/** Every sheet of the document, as `<package>/<path under src>`, discovered so a new sheet is read the moment it
 * exists. */
const sheets = (): { name: string; text: string }[] =>
  DOCUMENT.flatMap(([name, root]) =>
    (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".css"))
      .map((file) => file.split("\\").join("/"))
      .sort()
      .map((file) => ({ name: `${name}/${file}`, text: readFileSync(join(root, file), "utf8") })),
  );

/** The fights that stand (2026-11-30), each one owner's two rules in its own sheet. */
const STANDING: Record<string, Fight> = {
  ".vf-artifact-folder-picked": {
    in: ["field-app/frame/apps/live-apps.css"],
    on: ["grid-template-columns"],
  },
  ".vf-bar-copy": {
    in: ["field-app/field/desk/bar/selection-bar.css"],
    on: ["background", "padding"],
  },
  ".vf-ds-shelf-plate": {
    in: ["field-app/design-system/styles/scenes.css"],
    on: ["display", "min-height", "padding"],
  },
  ".vf-godview-monitor-stage": { in: ["field-app/godview/godview.css"], on: ["transition"] },
  ".vf-godview-terminal-deck": { in: ["field-app/godview/godview.css"], on: ["transition"] },
  ".vf-last-run-note": { in: ["field-app/godview/godview.css"], on: ["color"] },
  ".vf-needs-refused": { in: ["field-app/chat/needs-card.css"], on: ["color"] },
  ".vf-peek-past-summary": { in: ["field-app/frame/peek.css"], on: ["color"] },
  ".vf-plugins-community-refused": {
    in: ["field-app/frame/plugins/plugins.css"],
    on: ["color"],
  },
  ".vf-plugins-page-refused": { in: ["field-app/frame/plugins/plugins.css"], on: ["color"] },
  ".vf-ts-path": { in: ["field-app/panels/terminal/terminal-settings.css"], on: ["margin"] },
  ".vf-vitals-capture__note": {
    in: ["field-app/vitals/vitals-capture.css"],
    on: ["white-space"],
  },
};

describe("one class, one meaning", () => {
  it("no class is given two plain top-level rules that fight over a property, but for the pinned ones", () => {
    const all = sheets();
    // the walk found the document: a row that read no sheet would pass on nothing
    expect(all.length).toBeGreaterThan(60);
    expect(all.some((sheet) => sheet.name === "design-kit/tokens.css")).toBe(true);
    expect(all.some((sheet) => sheet.name === "field-app/frame/plugins/plugins.css")).toBe(true);
    const rules: ClassRule[] = all.flatMap((sheet) => classRules(sheet.name, sheet.text));
    expect(rules.length).toBeGreaterThan(1000);
    expect(fights(rules)).toEqual(STANDING);
  });

  it("the reader finds the fight BP-S6 wrote, in one sheet and across two", () => {
    const popup = `
      /* the popup's head; a brace in a comment } and a string */
      @import "./other.css";
      .head { display: flex; height: 64px; gap: 8px; content: "}"; }
      .row { display: flex; gap: 12px; border-radius: 14px; }
      .row:hover, .row[data-hot="true"] { background: red; }
    `;
    const settings = `
      .row { display: grid; gap: 6px; padding: 8px; }
      .row + .row { border-top: 1px solid; }
      .head { display: grid; gap: 4px; }
    `;
    const one = classRules("popup.css", `${popup}\n${settings}`);
    expect(one.map((rule) => rule.name)).toEqual([".head", ".row", ".row", ".head"]);
    expect(fights(one)).toEqual({
      ".head": { in: ["popup.css"], on: ["display", "gap"] },
      ".row": { in: ["popup.css"], on: ["display", "gap"] },
    });
    expect(
      fights([...classRules("popup.css", popup), ...classRules("settings.css", settings)]),
    ).toEqual({
      ".head": { in: ["popup.css", "settings.css"], on: ["display", "gap"] },
      ".row": { in: ["popup.css", "settings.css"], on: ["display", "gap"] },
    });
  });

  it("the reader passes what is no fight", () => {
    const sheet = `
      .a { display: flex; }
      .a { color: red; }
      .b { display: flex; }
      .b { display:   flex ; }
      .c { display: flex; }
      @media (width < 600px) { .c { display: grid; } }
      @supports (display: grid) { .c { display: block; } }
      .d { display: flex; }
      .d > input, .wrap .d, :is(.d, .e) span { display: grid; }
      .f, .g { margin: 0; }
      .g { margin: 0; padding: 1px; }
    `;
    const rules = classRules("sheet.css", sheet);
    expect(rules.map((rule) => rule.name)).toEqual([
      ".a",
      ".a",
      ".b",
      ".b",
      ".c",
      ".d",
      ".f",
      ".g",
      ".g",
    ]);
    expect(fights(rules)).toEqual({});
  });
});
