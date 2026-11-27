import * as pane from "@vibefield/plugin-browser-pane";
import * as phone from "@vibefield/plugin-simulator";
import { LoroDoc, LoroMap } from "loro-crdt";
import { buildRegistry } from "../src/field-engine";
import { objectBindingsFrom } from "../src/plugin-host/build-widget";

// WO-2, WO-3 (2026-11-27) — the two shipping kinds that live where they are made, bundled as the product bundles them,
// and the board's raw cells. Nothing here reaches the home cell (homes/home-cell.ts): the older-build rows import this
// module, and stay a build from before WO-2 as far as that cell goes.

/** A registry with the browser pane and the iOS Simulator. */
export function bothKinds() {
  return buildRegistry({
    generation: -1,
    staged: [],
    bundled: [
      {
        manifest: pane.browserPaneManifest,
        mod: pane.browserPaneRenderer,
        objectBindings: objectBindingsFrom(
          pane,
          pane.browserPaneManifest.contributes?.objects ?? [],
        ),
      },
      {
        manifest: phone.simulatorManifest,
        mod: phone.simulatorRenderer,
        objectBindings: objectBindingsFrom(
          phone,
          phone.simulatorManifest.contributes?.objects ?? [],
        ),
      },
    ],
  });
}

/** Where the board holds an object's home: one cell of the object's own map in the document (strata names a component's
 * cell `comp:<name>`; the home is the data cell of the behavior `vibefield_host:home`). */
export const HOME_CELL = "comp:behavior:vibefield_host:home";

/** The board's bytes as a document: its state, as a reader with no engine at all reads it. */
export function rawDocOf(bytes: Uint8Array): LoroDoc {
  const doc = new LoroDoc();
  doc.import(bytes);
  return doc;
}

/** Every cell of the object `key`, raw, as the document holds it. */
export function rawCellsOf(bytes: Uint8Array, key: string): Record<string, unknown> {
  const entity = rawDocOf(bytes).getMap("entities").get(key);
  if (!(entity instanceof LoroMap)) throw new Error(`no object ${key} in the document`);
  return entity.toJSON() as Record<string, unknown>;
}

/** The names of the board's meta words (where its version gate reads the packs a board needs). */
export function metaWordsOf(bytes: Uint8Array): string[] {
  return Object.keys(rawDocOf(bytes).getMap("meta").toJSON() as Record<string, unknown>).sort();
}
