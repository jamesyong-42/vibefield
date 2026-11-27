import { SettingsRowDone, SettingsRowItems, type SettingsRowRequest } from "@vibefield/contracts";
import type { PageAct, PageList, PageServedRow } from "./plugins-model";
import type { PluginsPort } from "./plugins-port";
import { SETTINGS_WORDS } from "./plugins-words";

// A ROW'S DOOR (BP-S6, 2026-11-27; DESIGN.md §8 "Its settings", "Two more kinds of row"; BP-D21 A): what the page asks
// of whatever serves a row that keeps no value. A row names its server and nothing else, and the page never asks which
// plugin it draws: a method of the plugin's own service is asked through the popup's port (`SettingsRowRequest`, its
// answers parsed), and the host is asked by the power the plugin holds and the source the row names, through the doors
// the frame hands the popup (`HostRows`; the catalog hands fixture ones). A server here that serves no such row gives
// no door, and the row is not drawn. Every refusal and every answer the page can't read is said in the page's own
// words, never the server's text.

/** One item of a list, as the page draws it: its id (sent back with its acts), its name, its badge's light (a §2.11
 * light's id; `null` an unlit capsule; absent, its name alone), the line under it, the declared item acts it takes,
 * and whether its name and light are its own to change on its row. */
export interface RowItem {
  readonly id: string;
  readonly name: string;
  readonly light?: string | null;
  readonly line: string | null;
  readonly acts: readonly string[];
  readonly edits: boolean;
}

/** A list's read: its items, or `unread` — its server answered but it can't be read (§8 Its settings, Unread). */
export type RowRead =
  | { readonly kind: "items"; readonly items: readonly RowItem[] }
  | { readonly kind: "unread" };

/** What an act, a new item or an item's change came to: done, with what to say under its row (null: nothing to say),
 * or refused, with the words that say so. Both are said in the page's own words or the server's, never an error's. */
export type RowOutcome =
  | { readonly kind: "done"; readonly said: string | null }
  | { readonly kind: "refused"; readonly said: string };

/** An item's new name and light, as its row's edit takes them. */
export interface RowEdit {
  readonly name: string;
  readonly light: string | null;
}

/** A list's door: its read, an item's act, and where its server offers them, a new item, an item's change (with the
 * lights it may wear) and a word each time the list changes. */
export interface ListDoor {
  read(): Promise<RowRead>;
  act(item: RowItem, act: string): Promise<RowOutcome>;
  add?(name: string): Promise<RowOutcome>;
  edit?(item: RowItem, change: RowEdit): Promise<RowOutcome>;
  readonly lights?: readonly string[];
  onChange?(heard: () => void): () => void;
}

/** An act's door. */
export interface ActDoor {
  act(): Promise<RowOutcome>;
}

/** An honest state of what the host serves under a power, said over the rows (BP-1c's, for the Browser's). */
export interface RowNotice {
  readonly title: string;
  readonly description: string;
}

/** What the host serves, by the power a plugin holds and the source a row names: null where it serves nothing there. */
export interface HostRows {
  list(power: string, source: string): ListDoor | null;
  act(power: string, source: string): ActDoor | null;
  notice(power: string): RowNotice | null;
}

/** A host that serves no row: a harness with no desktop shell. */
export const NO_HOST_ROWS: HostRows = {
  list: () => null,
  act: () => null,
  notice: () => null,
};

/** The doors the page draws its rows through, each row resolved by its server alone. */
export interface RowDoors {
  list(row: PageList): ListDoor | null;
  act(row: PageAct): ActDoor | null;
  notice(row: PageServedRow): RowNotice | null;
}

export function rowDoors(port: PluginsPort, host: HostRows): RowDoors {
  const serve = port.serve?.bind(port);
  return {
    list: (row) =>
      row.server.by === "power"
        ? host.list(row.server.power, row.server.source)
        : serve === undefined
          ? null
          : serviceList(serve, row.server.method, row.key),
    act: (row) =>
      row.server.by === "power"
        ? host.act(row.server.power, row.server.source)
        : serve === undefined
          ? null
          : serviceAct(serve, row.server.method, row.key),
    notice: (row) => (row.server.by === "power" ? host.notice(row.server.power) : null),
  };
}

/** The port's door to a plugin's method. */
type Serve = NonNullable<PluginsPort["serve"]>;

/** A request sent to a plugin's method, its answer read as done with its words, or refused in the form's words. */
async function served(serve: Serve, method: string, request: SettingsRowRequest) {
  try {
    const done = SettingsRowDone.parse(await serve(method, request));
    return { kind: "done", said: done.said ?? null } satisfies RowOutcome;
  } catch {
    return { kind: "refused", said: SETTINGS_WORDS.refused } satisfies RowOutcome;
  }
}

function serviceList(serve: Serve, method: string, row: string): ListDoor {
  return {
    async read() {
      try {
        const answer = SettingsRowItems.parse(await serve(method, { op: "read", row }));
        return {
          kind: "items",
          items: answer.items.map((item) => ({
            id: item.id,
            name: item.name,
            line: item.line ?? null,
            acts: item.acts,
            edits: false,
          })),
        };
      } catch {
        return { kind: "unread" };
      }
    },
    act: (item, act) => served(serve, method, { op: "act", row, act, item: item.id }),
    add: (name) => served(serve, method, { op: "add", row, name }),
  };
}

function serviceAct(serve: Serve, method: string, row: string): ActDoor {
  return { act: () => served(serve, method, { op: "act", row, act: row }) };
}
