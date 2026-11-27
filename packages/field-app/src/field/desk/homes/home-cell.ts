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
// A plugin imports no ICE (wall R10), so it holds no transaction to write a cell with; its kind writes props, and ICE's
// `setWidgetProps` refuses a name its type does not declare. An agent's tools reach the board through the applier,
// whose place (`widgetSpawnInits`) and acts (`setWidgetProps`, the kind's declared props) refuse any other name.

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

/** An object's home as its cell holds it, or undefined: no cell, or one this build cannot read (no home). */
export function homeOf(world: World, e: Entity): ObjectHome | undefined {
  const raw = world.get(e, HomeCell.component);
  if (raw === undefined) return undefined;
  const read = ObjectHome.safeParse(raw);
  return read.success ? read.data : undefined;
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
