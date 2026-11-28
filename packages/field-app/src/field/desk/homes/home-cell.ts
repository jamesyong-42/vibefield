import {
  type ComponentInit,
  defineBehavior,
  type Entity,
  type GuardedTx,
  PrefabId,
  p,
  type WidgetGroup,
  type WidgetType,
  type World,
} from "@vibecook/ice";
import { ObjectHome } from "@vibefield/contracts";
import { typeDefinition } from "../../../plugin-host/build-widget";

// WO-2 (2026-11-27) — WHERE A WHERE-MADE OBJECT LIVES: its HOME, a cell the host keeps on the object beside its kind's
// props, never one of them: `{ device, at, how }` (contracts' `ObjectHome`), the desktop by its stable id.
//
// Why this cell, read in ICE 0.23.0's installed package. A widget's entity takes only its prefab's eligible components
// (its group cells `<type>:<group>`, Position, Size, Opacity, its PrefabId): `guardedTransaction` refuses any other as
// "not durable-eligible", and `defineWidget` lets no host add one, so the plan's `<type>:home` cannot be written. The
// one cell ICE takes on EVERY entity is a durable behavior's data component (BF-D6, `widget/spawn.d.ts`: "a behavior is
// eligible on every entity by definition"). So the home is the data of a durable behavior the host defines and no
// engine runs ("a behavior that is defined but never registered costs nothing and does nothing"): the cell
// `behavior:vibefield_host:home`. It syncs and undoes with its object as any cell does. An older build, which never
// defined it, skips the cell (strata skips an unresolved durable name, never misbinding it), and no version marker is
// stamped (only an engine's REGISTERED durable behavior stamps `engine.behavior.<name>.<v>`), so it opens the board as
// before. The namespace holds an underscore, which no plugin id may (its segments are `[a-z][a-z0-9-]*`), so no plugin's
// behavior can be named into it.
//
// Who may write it: this window's homes service alone (homes.ts), at a making on this desktop and at the one-time claim.
// An agent's tools reach the board through the applier, whose place (`widgetSpawnInits`) and acts (`setWidgetProps`, the
// kind's declared props) refuse any other name. A plugin's kind writes its props, and ICE's `setWidgetProps` refuses a
// name its type does not declare.
// *Corrected WO mend A, 2026-11-28 (E9):* this said "a plugin holds no transaction to write a cell with". It does: a
// kind writes cells through its host's documents (the pane's hand), and the SDK re-exports `defineBehavior`. ICE 0.23.0
// does not refuse a second `defineBehavior` of a name already defined with the same shape: it hands back the defined
// handle, whose component is this cell. So the SDK's `defineBehavior` (plugin-sdk `behavior.ts`) refuses a name whose
// namespace no plugin id can hold, and a plugin is never handed this cell's handle by name.

/** The home's behavior name: `<namespace>:<name>`, its namespace no plugin id can hold. */
export const HOME_BEHAVIOR = "vibefield_host:home";

/** The home's cell: the data component of a durable behavior no engine runs. */
export const HomeCell = defineBehavior(HOME_BEHAVIOR, {
  store: "durable",
  schema: {
    device: p.string(),
    at: p.string(),
    // WO mend A2, 2026-11-28 (R3): a string the contract (`ObjectHome`) classifies, never an enum strata decodes: a later
    // build's word must read as a home this build cannot read, never as no cell at all (strata drops a cell whose enum
    // value it does not know)
    how: p.string(),
  },
});

/** An object's home as this build reads its cell: none written (`none`), a home (`home`), or a cell this build cannot read
 * (`unreadable`: a later build's, a peer's or a plugin's that is no home this build knows). WO mend A, 2026-11-28 (A2): an
 * unreadable home is left alone, never read as no home: it is not claimed, not run, and nothing kept for it is dropped. */
export type HomeRead =
  | { readonly is: "none" }
  | { readonly is: "home"; readonly home: ObjectHome }
  | { readonly is: "unreadable" };

export function readHome(world: World, e: Entity): HomeRead {
  const raw = world.get(e, HomeCell.component);
  if (raw === undefined) return { is: "none" };
  const read = ObjectHome.safeParse(raw);
  return read.success ? { is: "home", home: read.data } : { is: "unreadable" };
}

/** An object's home as its cell holds it, or undefined: no cell, or one this build cannot read (`readHome` tells the two
 * apart; a reader that writes on it must). */
export function homeOf(world: World, e: Entity): ObjectHome | undefined {
  const read = readHome(world, e);
  return read.is === "home" ? read.home : undefined;
}

// WO mend A, 2026-11-28 (A1) — THE MOVE'S MARK: a second host cell, written in the transaction that clears an object's
// staying props off the board (home-move.ts) and in the one that puts them back (`restoreStays`), so a desktop that reads
// the board knows whose move left its staying props as they are. `moved`: that desktop's move took them (into its own
// store); `restored`: a desktop whose claim lost late put back what its own move took. The same host namespace and the
// same reasons as the home's cell (above); an older build skips it.
// WO mend A2, 2026-11-28 (R1): the mark and the cells it speaks of are separate keys of the object's map, each resolved
// by its own last writer, so a merge can leave a page from one desktop's clear under another desktop's put-back mark. So
// the mark carries `fp`, a digest of every staying value as its own transaction left them, and it is TRUE only while the
// board's staying values match it (`markOn`): a mark that does not match says nothing (`unknown`), and a desktop reading it waits.

/** The mark's behavior name. */
export const MOVE_MARK_BEHAVIOR = "vibefield_host:moved";

/** The mark's cell: the data component of a durable behavior no engine runs. */
export const MoveMarkCell = defineBehavior(MOVE_MARK_BEHAVIOR, {
  store: "durable",
  schema: {
    device: p.string(),
    // R3: a string this build classifies, as the home's `how`
    how: p.string(),
    fp: p.string(),
  },
});

export interface MoveMark {
  readonly device: string;
  readonly how: "moved" | "restored";
}

/** The mark as the board holds it now: none; a mark whose digest matches the board's staying values (`true`); or one
 * that says nothing true of them (`unknown`: its digest does not match, or this build cannot read it). */
export type MarkReading =
  | { readonly is: "none" }
  | { readonly is: "true"; readonly mark: MoveMark }
  | { readonly is: "unknown"; readonly mark?: MoveMark };

const MARK_DEVICE_CHARS = 128;
const MARK_FP_CHARS = 32;

/** The mark `e` carries, whatever the board's values: none, a mark, or one this build cannot read. */
export function moveMarkOf(world: World, e: Entity): MoveMark | "unreadable" | undefined {
  const raw = world.get(e, MoveMarkCell.component) as Record<string, unknown> | undefined;
  if (raw === undefined) return undefined;
  const { device, how } = raw;
  return typeof device === "string" &&
    device.length > 0 &&
    device.length <= MARK_DEVICE_CHARS &&
    (how === "moved" || how === "restored")
    ? { device, how }
    : "unreadable";
}

/** The mark read against the board's staying values now (R1). */
export function markOn(
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
): MarkReading {
  const raw = world.get(e, MoveMarkCell.component) as Record<string, unknown> | undefined;
  if (raw === undefined) return { is: "none" };
  const mark = moveMarkOf(world, e);
  if (mark === "unreadable" || mark === undefined) return { is: "unknown" };
  const fp = raw["fp"];
  return typeof fp === "string" &&
    fp.length <= MARK_FP_CHARS &&
    fp === staysPrint(world, e, widget, travels)
    ? { is: "true", mark }
    : { is: "unknown", mark };
}

/** Whether a desktop `device` may keep the board's staying values of `e` as the object's own (its move's store half):
 * no move has spoken of them, or a true mark says they are a put-back, or this desktop's own clear. Another desktop's
 * true `moved` mark (its clear's defaults), and any mark that says nothing true, wait. */
export function boardValuesOwn(
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
  device: string,
): boolean {
  const read = markOn(world, e, widget, travels);
  if (read.is === "none") return true;
  if (read.is === "unknown") return false;
  return read.mark.how === "restored" || read.mark.device === device;
}

/** cyrb53: a 53-bit digest, as base 36 (a fingerprint the board's own values are told by, never a secret's guard). */
function digest(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The digest of `e`'s staying values as the board holds them, raw, with `written` (what the caller's transaction writes:
 * a name to its raw value) laid over them. */
export function staysPrint(
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
  written: Readonly<Record<string, unknown>> = {},
): string {
  const values = staysOf(widget, travels).map(({ group, names }) => {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    return [
      group.name,
      names.map((name) => (Object.hasOwn(written, name) ? written[name] : cell?.[name]) ?? null),
    ];
  });
  return digest(JSON.stringify(values));
}

/** Write `mark` into `e`'s mark cell inside the caller's transaction, its digest the board's staying values with
 * `written` (what the same transaction writes) laid over them. Answers whether it wrote (false: it held that mark). */
export function writeMoveMark(
  tx: GuardedTx,
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
  mark: MoveMark,
  written: Readonly<Record<string, unknown>>,
): boolean {
  const cell = {
    device: mark.device,
    how: mark.how,
    fp: staysPrint(world, e, widget, travels, written),
  };
  const was = world.get(e, MoveMarkCell.component) as Record<string, unknown> | undefined;
  if (was?.["device"] === cell.device && was["how"] === cell.how && was["fp"] === cell.fp)
    return false;
  if (was === undefined) tx.addComponent(e, MoveMarkCell.component, cell);
  else tx.edit(e).set(MoveMarkCell.component, cell);
  return true;
}

/** Write `home` into `e`'s cell inside the caller's transaction: added, or set whole where the object holds one. */
export function writeHome(tx: GuardedTx, world: World, e: Entity, home: ObjectHome): void {
  const cell = { device: home.device, at: home.at, how: home.how };
  if (world.get(e, HomeCell.component) === undefined) tx.addComponent(e, HomeCell.component, cell);
  else tx.edit(e).set(HomeCell.component, cell);
}

/** What the window reads of a kind that lives where it is made: the props that go with the board. */
export interface WhereMadeKind {
  readonly travels: readonly string[];
}
export type WhereMadeOf = (type: string) => WhereMadeKind | undefined;

/** The window's own reading of a type (WO-1's `TypeDefinition`): where-made, with what travels, or undefined. */
export const whereMadeOfTypes: WhereMadeOf = (type) => {
  const definition = typeDefinition(type);
  return definition?.lives === "where-made" ? { travels: definition.travels ?? [] } : undefined;
};

/** The type of `e`, by its durable identity stamp. */
export const typeOfEntity = (world: World, e: Entity): string | undefined => {
  const id = world.get(e, PrefabId)?.id;
  return typeof id === "string" ? id : undefined;
};

/** The props of a type that STAY on the desktop its object lives on: every declared prop its `travels` does not name,
 * by the group cell that holds it (a group may hold staying and travelling props together: the pane's `props`). */
export function staysOf(
  widget: WidgetType,
  travels: readonly string[],
): readonly { readonly group: WidgetGroup; readonly names: readonly string[] }[] {
  const out: { group: WidgetGroup; names: string[] }[] = [];
  for (const group of widget.groups) {
    const names = Object.keys(group.fields).filter((name) => !travels.includes(name));
    if (names.length > 0) out.push({ group, names });
  }
  return out;
}

/** A group cell's raw default, field by field, as a spawn writes it: the widget prefab's own init for that cell. */
function rawDefaults(widget: WidgetType, group: WidgetGroup): Readonly<Record<string, unknown>> {
  const init = widget.prefab.components.find(
    (entry: ComponentInit) => entry[0] === group.component,
  );
  return (init?.[1] ?? {}) as Readonly<Record<string, unknown>>;
}

/** The staying props `e` holds on the board, each as its prop's value (a json prop's string parsed, as a kind reads it). */
export function staysOnBoard(
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { group, names } of staysOf(widget, travels)) {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    for (const name of names) {
      const value = cell?.[name];
      if (value === undefined) continue;
      out[name] =
        group.fields[name]?.kind === "json" && typeof value === "string" ? parseOr(value) : value;
    }
  }
  return out;
}

const parseOr = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** A staying prop's value as its group cell holds it: a json prop as its string, as the board keeps it. */
const rawOf = (field: { readonly kind?: string } | undefined, value: unknown): unknown =>
  field?.kind === "json" && typeof value !== "string" ? JSON.stringify(value) : value;

/** Whether every value in `values` (a kind's reading: a json prop parsed) is its staying prop's default. A name its kind
 * does not declare as staying counts for nothing. */
export function keptAtDefaults(
  widget: WidgetType,
  travels: readonly string[],
  values: Readonly<Record<string, unknown>>,
): boolean {
  for (const { group, names } of staysOf(widget, travels)) {
    const defaults = rawDefaults(widget, group);
    for (const name of names)
      if (Object.hasOwn(values, name) && rawOf(group.fields[name], values[name]) !== defaults[name])
        return false;
  }
  return true;
}

/**
 * WO mend A, 2026-11-28 (A1) — put back on the board what a move took, inside the caller's transaction: each staying prop
 * `values` names whose board value is at its default now (what the clear left) is set to it, raw as its cell keeps it;
 * every other field is copied as the cell holds it, byte for byte, as `clearStays` does. Answers what it wrote: each name
 * it put back, to its raw value.
 */
export function restoreStays(
  tx: GuardedTx,
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const restored: Record<string, unknown> = {};
  for (const { group, names } of staysOf(widget, travels)) {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    if (cell === undefined) continue;
    const defaults = rawDefaults(widget, group);
    const back = names.filter((name) => {
      if (!Object.hasOwn(values, name)) return false;
      const raw = rawOf(group.fields[name], values[name]);
      return cell[name] === defaults[name] && raw !== defaults[name];
    });
    if (back.length === 0) continue;
    const next: Record<string, unknown> = { ...cell };
    for (const name of back) {
      next[name] = rawOf(group.fields[name], values[name]);
      restored[name] = next[name];
    }
    tx.edit(e).set(group.component, next);
  }
  return restored;
}

/** Whether any staying prop of `e` differs from its kind's default on the board. */
export function staysAway(
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
): boolean {
  for (const { group, names } of staysOf(widget, travels)) {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    const defaults = rawDefaults(widget, group);
    if (names.some((name) => cell?.[name] !== undefined && cell[name] !== defaults[name]))
      return true;
  }
  return false;
}

/**
 * Put `e`'s staying props back to their kind's defaults on the board, inside the caller's transaction, field by field.
 * A group cell is one whole value in the document (strata keeps a component as one cell), so a cell is written only when
 * one of its staying props differs, and is written as the value it holds now with those fields alone at their defaults:
 * every other field, a travelling prop included, is copied raw, as the cell holds it (a json prop's string untouched),
 * so it stays byte for byte. Answers what it wrote: each name it put back, to its raw default.
 */
export function clearStays(
  tx: GuardedTx,
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
): Record<string, unknown> {
  const cleared: Record<string, unknown> = {};
  for (const { group, names } of staysOf(widget, travels)) {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    if (cell === undefined) continue;
    const defaults = rawDefaults(widget, group);
    const off = names.filter((name) => cell[name] !== defaults[name]);
    if (off.length === 0) continue;
    const next: Record<string, unknown> = { ...cell };
    for (const name of off) {
      next[name] = defaults[name];
      cleared[name] = defaults[name];
    }
    tx.edit(e).set(group.component, next);
  }
  return cleared;
}

/** WO mend A2, 2026-11-28 (R13): the props of `widget` that stay, each at its kind's default, as a kind reads it (a json
 * prop parsed). */
export function staysDefaults(
  widget: WidgetType,
  travels: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { group, names } of staysOf(widget, travels)) {
    const defaults = rawDefaults(widget, group);
    for (const name of names) {
      const raw = defaults[name];
      out[name] =
        group.fields[name]?.kind === "json" && typeof raw === "string" ? parseOr(raw) : raw;
    }
  }
  return out;
}

/** WO mend A2 (cost 2): whether two staying values are the same, as a kind reads them. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
