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
    how: p.enum(["made", "claimed"]),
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
// the board knows whose move left its staying props at their defaults. `moved`: that desktop's move took them (into its
// own store); `restored`: a desktop whose claim lost late put back what its own move took. A desktop whose move finds
// ANOTHER desktop's `moved` mark keeps nothing as moved: the board's staying props are that desktop's clear, not the
// object's values, and the desktop that holds them puts them back (homes.ts). The same host namespace and the same
// reasons as the home's cell (above); an older build skips it.

/** The mark's behavior name. */
export const MOVE_MARK_BEHAVIOR = "vibefield_host:moved";

/** The mark's cell: the data component of a durable behavior no engine runs. */
export const MoveMarkCell = defineBehavior(MOVE_MARK_BEHAVIOR, {
  store: "durable",
  schema: {
    device: p.string(),
    how: p.enum(["moved", "restored"]),
  },
});

export interface MoveMark {
  readonly device: string;
  readonly how: "moved" | "restored";
}

/** The mark `e` carries: none, a mark, or one this build cannot read (read as another desktop's move: nothing is kept as
 * moved over it, so a value is never lost to it; at worst a move waits). */
export function moveMarkOf(world: World, e: Entity): MoveMark | "unreadable" | undefined {
  const raw = world.get(e, MoveMarkCell.component) as Record<string, unknown> | undefined;
  if (raw === undefined) return undefined;
  const { device, how } = raw;
  return typeof device === "string" && device.length > 0 && (how === "moved" || how === "restored")
    ? { device, how }
    : "unreadable";
}

/** Whether `e`'s staying props are at their defaults by ANOTHER desktop's move (its `moved` mark, or a mark this build
 * cannot read): a desktop `device` keeps none of them as moved. */
export function clearedByAnother(world: World, e: Entity, device: string): boolean {
  const mark = moveMarkOf(world, e);
  return mark === "unreadable" || (mark?.how === "moved" && mark.device !== device);
}

/** Write `mark` into `e`'s mark cell inside the caller's transaction (unless it holds it already). */
export function writeMoveMark(tx: GuardedTx, world: World, e: Entity, mark: MoveMark): void {
  const was = moveMarkOf(world, e);
  if (was !== "unreadable" && was?.device === mark.device && was.how === mark.how) return;
  const cell = { device: mark.device, how: mark.how };
  if (world.get(e, MoveMarkCell.component) === undefined)
    tx.addComponent(e, MoveMarkCell.component, cell);
  else tx.edit(e).set(MoveMarkCell.component, cell);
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
 * every other field is copied as the cell holds it, byte for byte, as `clearStays` does. Answers the names it put back.
 */
export function restoreStays(
  tx: GuardedTx,
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
  values: Readonly<Record<string, unknown>>,
): string[] {
  const restored: string[] = [];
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
    for (const name of back) next[name] = rawOf(group.fields[name], values[name]);
    tx.edit(e).set(group.component, next);
    restored.push(...back);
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
 * so it stays byte for byte. Answers the names it put back.
 */
export function clearStays(
  tx: GuardedTx,
  world: World,
  e: Entity,
  widget: WidgetType,
  travels: readonly string[],
): string[] {
  const cleared: string[] = [];
  for (const { group, names } of staysOf(widget, travels)) {
    const cell = world.get(e, group.component) as Record<string, unknown> | undefined;
    if (cell === undefined) continue;
    const defaults = rawDefaults(widget, group);
    const off = names.filter((name) => cell[name] !== defaults[name]);
    if (off.length === 0) continue;
    const next: Record<string, unknown> = { ...cell };
    for (const name of off) next[name] = defaults[name];
    tx.edit(e).set(group.component, next);
    cleared.push(...off);
  }
  return cleared;
}
