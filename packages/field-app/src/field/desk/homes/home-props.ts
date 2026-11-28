import {
  Active,
  type CanvasEngine,
  type Entity,
  selectedEntities,
  type WidgetType,
} from "@vibecook/ice";
import { PAGES_PANE_ADDRESS_PROP, PAGES_PANE_RUN_PROP } from "@vibefield/contracts";
import { getRendererLogger } from "../../../logging";
import { staysOf, typeOfEntity, type WhereMadeOf, whereMadeOfTypes } from "./home-cell";
import { homesFor } from "./homes";

// WO-5 (2026-11-27) — WHAT AN OBJECT IS ON THIS DESKTOP, as the host's own readers read it (the applier's summaries and
// undo, the live gate's reading of a pane's run, Godview's sticker): for an object of a kind that lives where it is made,
// its board's travelling props, and the props that stay read from this desktop's store where it lives here, never from
// the board. The kinds read the same through `DESK_HOMES` (the plugins' home.ts), so the host and a kind never read an
// object two ways.
//  - A kind that lives everywhere, or an object no document keys: its board's props, as before.
//  - WO mend A (2026-11-28, A8): no homes running for the desk (they start with its mount): what stays at its kind's
//    defaults, never the board's (it fails closed, as `DESK_HOMES` does).
//  - Here: what stays at its kind's defaults, with what this desktop keeps over them (its writes in flight included).
//  - Elsewhere, or where it lives is not settled: what stays at its kind's defaults. A board that still carries a value
//    (an older build's, before the desktop it lives on moved it) is never read here.
// And the makers' half: a maker splits what it was asked to make an object with into the board's and the store's.

/** A json prop's default as its kind reads it: the board's string of it, parsed. */
const readField = (field: { readonly kind?: string }, raw: unknown): unknown => {
  if (field.kind !== "json" || typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

/** The props of `widget` that stay, each at its kind's default (as a kind reads it). */
function staysAtDefaults(widget: WidgetType, travels: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { group, names } of staysOf(widget, travels)) {
    const init = widget.prefab.components.find((entry) => entry[0] === group.component);
    const defaults = (init?.[1] ?? {}) as Readonly<Record<string, unknown>>;
    for (const name of names) {
      const field = group.fields[name];
      if (field !== undefined) out[name] = readField(field, defaults[name]);
    }
  }
  return out;
}

// ── the kind's schema, for what stays (WO mend B, 2026-11-28; the panel's E1) ──────────────────────────────────────────
// ICE checks a prop against its kind's declared schema (its bounds, its enum, a json prop's shape) at every spawn and
// `setWidgetProps`. What stays never reaches either, so it is checked here, the same way, before any of it is kept
// (a place, an act, an undo, a kind's `setHomeProps`), and again as it is read back: a kept value that fails reads as its
// kind's default, and the problem is logged by the prop's name, never its value.

type Field = WidgetType["groups"][number]["fields"][string];

/** The props of `widget` that stay, each by its declared field. */
function stayingFields(widget: WidgetType, travels: readonly string[]): Map<string, Field> {
  const out = new Map<string, Field>();
  for (const { group, names } of staysOf(widget, travels))
    for (const name of names) {
      const field = group.fields[name];
      if (field !== undefined) out.set(name, field);
    }
  return out;
}

/** `value` as `field` takes it: a json prop's value (its board string parsed), or undefined where it fails. */
function checked(field: Field, value: unknown): { readonly value: unknown } | undefined {
  let read = value;
  if (field.kind === "json" && typeof value === "string") {
    try {
      read = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  const said = field["~standard"].validate(read);
  return "issues" in said && said.issues !== undefined ? undefined : { value: read };
}

/** The names already said to fail, so a value read every frame is logged once. */
const told = new Set<string>();
function tellUnreadable(type: string, prop: string, why: "kept" | "written"): void {
  const said = `${type}\u0000${prop}\u0000${why}`;
  if (told.has(said)) return;
  if (told.size > 256) told.clear();
  told.add(said);
  getRendererLogger()
    .child({ component: "desk.homes" })
    .warn(
      why === "kept" ? "renderer.desk.home_prop_unreadable" : "renderer.desk.home_prop_refused",
      why === "kept"
        ? "A prop kept on this desktop failed its kind's schema and reads as its default"
        : "A prop that stays failed its kind's schema and was not kept",
      { type, prop },
    );
}

/** `values` (props of a `type` object that stay) as its kind's schema takes them: each one that passes (a json prop as its
 * value), a `null` (taken out) as it is, and the names of the rest: one that fails, one the kind does not declare as
 * staying. A kind that lives everywhere, or one this window has no type for: none taken, every name refused. */
export function checkStays(
  engine: CanvasEngine,
  type: string,
  values: Readonly<Record<string, unknown>>,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): { readonly ok: Record<string, unknown>; readonly bad: readonly string[] } {
  const kind = whereMade(type);
  const widget = engine.catalog.widget(type);
  const fields =
    kind === undefined || widget === undefined
      ? new Map<string, Field>()
      : stayingFields(widget, kind.travels);
  const ok: Record<string, unknown> = {};
  const bad: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    const field = fields.get(name);
    const read =
      field === undefined ? undefined : value === null ? { value } : checked(field, value);
    if (read === undefined) {
      bad.push(name);
      if (field !== undefined) tellUnreadable(type, name, "written");
    } else ok[name] = read.value;
  }
  return { ok, bad };
}

/** What this desktop keeps for a `type` object, as its kind reads it: each value its schema takes, the rest left out
 * (read as its default) and logged by name. */
export function keptAsDeclared(
  engine: CanvasEngine,
  type: string,
  kept: Readonly<Record<string, unknown>>,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): Record<string, unknown> {
  const kind = whereMade(type);
  const widget = engine.catalog.widget(type);
  if (kind === undefined || widget === undefined) return {};
  const fields = stayingFields(widget, kind.travels);
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(kept)) {
    const field = fields.get(name);
    const read = field === undefined ? undefined : checked(field, value);
    if (read === undefined) tellUnreadable(type, name, "kept");
    else out[name] = read.value;
  }
  return out;
}

/** `e`'s props as this desktop reads them, from `board` (its declared props as the board holds them). */
export function propsHere(
  engine: CanvasEngine,
  e: Entity,
  board: Readonly<Record<string, unknown>>,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): Record<string, unknown> {
  const type = typeOfEntity(engine.world, e);
  const kind = type === undefined ? undefined : whereMade(type);
  // a kind that lives everywhere is its board's props, asked nothing more
  if (kind === undefined) return { ...board };
  const widget = type === undefined ? undefined : engine.catalog.widget(type);
  const homes = homesFor(engine);
  const key = engine.docs.current()?.store.keyOf(e) as string | undefined;
  const state = key === undefined ? undefined : (homes?.stateOf(key) ?? "settling");
  if (widget === undefined || state === undefined) return { ...board };
  const stays = staysAtDefaults(widget, kind.travels);
  const out: Record<string, unknown> = { ...board, ...stays };
  // WO mend B: what it keeps, as its kind's schema takes it (a value that fails reads as its default)
  if (state === "here" && key !== undefined && homes !== null && type !== undefined)
    for (const [name, value] of Object.entries(
      keptAsDeclared(engine, type, homes.kept(key)?.props ?? {}, whereMade),
    ))
      if (Object.hasOwn(stays, name)) out[name] = value;
  return out;
}

/** `props` split for a maker of a `type` object: what the board takes (what travels, and anything the kind does not
 * declare, which the spawn refuses as before) and what this desktop keeps. A kind that lives everywhere, or a desk with
 * no homes running: the board's all. WO mend A (2026-11-28, A8): an object made so is a pre-homes object (no stamp is
 * written without homes), so the first desktop whose homes run claims it and moves what stays off the board into its
 * store, as for any made before homes; it is read covered until then (`propsHere`, `DESK_HOMES`, the gate).
 * WO mend B (2026-11-28): what stays is checked against the kind's schema, as the spawn checks the board's half: `stays`
 * holds what passes, and `bad` names what does not (a place refuses then; every other maker keeps none of it). */
export function splitForMaking(
  engine: CanvasEngine,
  type: string,
  props: Readonly<Record<string, unknown>>,
  whereMade: WhereMadeOf = whereMadeOfTypes,
): {
  readonly board: Record<string, unknown>;
  readonly stays: Record<string, unknown>;
  readonly bad: readonly string[];
} {
  const kind = whereMade(type);
  const widget = engine.catalog.widget(type);
  if (kind === undefined || widget === undefined || homesFor(engine) === null)
    return { board: { ...props }, stays: {}, bad: [] };
  const staying = new Set(staysOf(widget, kind.travels).flatMap(({ names }) => names));
  const board: Record<string, unknown> = {};
  const stays: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props))
    (staying.has(name) ? stays : board)[name] = value;
  const { ok, bad } = checkStays(engine, type, stays, whereMade);
  return { board, stays: ok, bad };
}

// ── copies (WO mend B, 2026-11-28) ─────────────────────────────────────────────────────────────────────────────────────

/** The props that stay which are a run's CUSTODY: its run and its run's address, set by VibeField for a pane a run's room
 * placed. A copy never carries them (it is the person's, never the run's), and no plugin writes the run. */
export const CUSTODY_PROPS: readonly string[] = [PAGES_PANE_RUN_PROP, PAGES_PANE_ADDRESS_PROP];

/** What a copy of `key` takes of what this desktop keeps for it: all of it but a run's custody; nothing where it does not
 * live here (a copy made here of one that lives elsewhere starts as a new one does here). */
export function keptForCopy(engine: CanvasEngine, key: string): Record<string, unknown> {
  const homes = homesFor(engine);
  if (homes === null || homes.stateOf(key) !== "here") return {};
  const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
  const type = e === undefined ? undefined : typeOfEntity(engine.world, e);
  if (type === undefined) return {};
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(
    keptAsDeclared(engine, type, homes.kept(key)?.props ?? {}),
  ))
    if (!CUSTODY_PROPS.includes(name)) out[name] = value;
  return out;
}

/**
 * The bar's Duplicate (and More's): ICE's own `ops.duplicateSelection`, with each copy made where its source lives here
 * keeping what the source keeps on this desktop (DESIGN.md §8, "A copy made here", corrected 2026-11-28). ICE answers its
 * copies in its sources' order, a source of a type with no widget left out, so they are paired here with the selection
 * read the way it reads it; a pairing that does not hold keeps nothing. ⌘D and the ⌥-drag copy are ICE's alone and name
 * no source to the host: those copies start as a new one does (petition BP-2).
 */
export function duplicateKeeping(engine: CanvasEngine): void {
  const world = engine.world;
  const store = engine.docs.current()?.store;
  const homes = homesFor(engine);
  const sources =
    store === undefined
      ? []
      : selectedEntities(world).filter((e) => {
          const type = typeOfEntity(world, e);
          return (
            world.hasTag(e, Active) &&
            store.keyOf(e) !== undefined &&
            type !== undefined &&
            engine.catalog.widget(type) !== undefined
          );
        });
  const copies = engine.ops.duplicateSelection();
  if (homes === null || store === undefined || copies.length !== sources.length) return;
  copies.forEach((copy, i) => {
    const source = sources[i];
    const key = source === undefined ? undefined : (store.keyOf(source) as string | undefined);
    if (key === undefined || !world.isAlive(copy)) return;
    const kept = keptForCopy(engine, key);
    if (Object.keys(kept).length > 0) homes.madeHere(copy, kept);
  });
}

// ── the kit's placeholder (DESIGN.md §8 "An object that lives on another desktop", §9; ‹draft›) ────────────────────────

/** WO-5 (2026-11-27): what the kit's placeholder says (§9): the kind's title over "On ‹Mac›". */
export const placeholderWords = (
  title: string,
  desktop: { readonly name: string },
): { readonly title: string; readonly on: string; readonly label: string } => ({
  title,
  on: `On ${desktop.name}`,
  label: `${title} · On ${desktop.name}`,
});
