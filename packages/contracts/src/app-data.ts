// PB-3 (track PB, "Remember and know who", ruled 2026-11-26; PB-D4 (a), PB-D10 (a), PB-D11 (a), PB-D6 (a)) — an app's
// data service, asked at the app's OWN address. The page's library turns `vf.data.collection("trips").add(…)` into a
// plain HTTP request to `/.vibefield/v1/data/trips` on the origin that served the page; the tailnet door stamps who
// asks; fieldd's data service answers from one synced Loro document per app. Loro is infra: nothing below crosses to
// the page but JSON. Every shape here is the ONE contract between the two halves (PB-L16): the door checks against it,
// the library's words are made from it, and the fixtures `app-api-*` pin it.
//
// The four questions every call passes before any room answers (PB-L11, asking never widens):
//   1. declared?      the app's `vibefield.app.json` names the room (`uses`) and, for data, the collection (`rules`);
//   2. switched on?   data and identity come with every app (PB-L10); every other room waits for a later slice;
//   3. who asks?      the door's stamped login: the linked login is the owner, a missing one is NOBODY, a request
//                     through the public door is a guest, and invited people wait with PB-5;
//   4. within limits? APP_DATA_LIMITS, each refusal said in words (OVER_CAP and what it hit).
// And one more, before any of them: WHICH PAGE asks (2026-12-03). The door stamps the person's login on a request from
// any page on their device, so the request's `Origin` must be the app's own, and a write must carry one.

import { z } from "zod";

/** Where the app API lives on the app's own origin, and how the edge reaches fieldd. */
export const APP_API = {
  /** The prefix the page calls under, on the origin that served it. Through a shared link the same routes sit under
   * `/s/<key>/.vibefield/v1` (PB-2's door). */
  PREFIX: "/.vibefield/v1",
  /** The target path segment the edge forwards to: `http://127.0.0.1:<door>/a/<pathSecret>/<route>`. The floor
   * composes it (field-native `app_api_route`); fieldd's app door reads the secret behind it (PB-L18). */
  DOOR_SEGMENT: "a",
  /** The `service` of every UNAVAILABLE this service answers on its product side. */
  SERVICE: "app-data",
  /** The library an app's page loads from its own address: a classic script that sets `globalThis.vf`. */
  LIBRARY_CLASSIC: "/vf.js",
  /** The same library as an ES module: `import { vf } from "/.vibefield/v1/vf.mjs"`. */
  LIBRARY_MODULE: "/vf.mjs",
  /** The wire's version. A page asks `/.vibefield/v1`; a later wire keeps answering this one. */
  VERSION: 1,
} as const;

/** The bounds, each answered honestly when it is hit (OVER_CAP with the bound's name as `detail`). Sized for "a few
 * megabytes per app" (the page's word for PB-D4 (a)), not for a product's scale: an app that needs more keeps its own
 * server until a database stands behind the same calls (PB-L13). */
export const APP_DATA_LIMITS = {
  /** One row's JSON, its fields alone. */
  ROW_BYTES: 16 * 1024,
  /** Fields in one row. */
  ROW_FIELDS: 64,
  /** A field name's length. */
  FIELD_NAME_CHARS: 64,
  /** Rows in one collection. */
  ROWS_PER_COLLECTION: 2_000,
  /** Collections one app may declare; a manifest naming more is read up to this many. */
  COLLECTIONS: 32,
  /** All the rows of one app, as their JSON adds up (the document's own overhead is not counted). */
  APP_BYTES: 4 * 1024 * 1024,
  /** App documents per account: a new app's first row past it is refused. */
  APPS: 256,
  /** A request body, read before it is parsed. */
  BODY_BYTES: 64 * 1024,
  /** Rows in one list page; a page past it is cut and answers `next`. */
  PAGE_ROWS: 200,
  /** A query's `where` as sent (URL-decoded JSON). */
  QUERY_CHARS: 4_096,
  /** Calls per second per asker per app, as a token bucket refilled at this rate. */
  CALLS_PER_SECOND: 20,
  /** The bucket's depth: a page's first paint may ask a burst. */
  CALL_BURST: 60,
  /** Live streams open on one app at once, every asker together. */
  LIVE_STREAMS_PER_APP: 16,
  /** Live streams one asker may hold on one app (a page opens one; a reload races the old one closing). */
  LIVE_STREAMS_PER_ASKER: 4,
  /** Collections one live stream may watch. */
  LIVE_COLLECTIONS: 16,
  /** A comment line on an idle stream, so no proxy between closes it. */
  LIVE_KEEPALIVE_MS: 25_000,
  /** A stream whose unsent bytes pass this is closed: its page reconnects and lists again. */
  LIVE_QUEUED_BYTES: 1024 * 1024,
} as const;

/** The rooms of part two's door (PB, "Six rooms behind one door"). PB-3 answers `data` and identity (`me`, `app`, which
 * need no declaration); the others are named so a manifest that lists them reads, and a call to one is answered
 * honestly (`UNAVAILABLE`, state `not-built`) until its slice. */
export const APP_ROOMS = ["data", "files", "ai", "agent", "notify", "ask"] as const;
export const AppRoom = z.enum(APP_ROOMS);
export type AppRoom = z.infer<typeof AppRoom>;

/** Whether a room stands for an app: on, off (declared, waiting for the person's yes or for its slice), or never
 * asked for. */
export const AppRoomOn = z.enum(["on", "off", "not-declared"]);
export type AppRoomOn = z.infer<typeof AppRoomOn>;

/** Who a caller is to an app (PB-D11 (a)): the person by their login, an invited person (PB-5, deferred: nobody is a
 * member yet), or a nameless guest. A rule names the LEAST role it admits: `owner` admits the owner alone, `member`
 * the owner and members, `guest` everyone. */
export const APP_ROLES = ["owner", "member", "guest"] as const;
export const AppRole = z.enum(APP_ROLES);
export type AppRole = z.infer<typeof AppRole>;

const ROLE_RANK: Record<AppRole, number> = { owner: 2, member: 1, guest: 0 };

/** Does a caller of `role` meet a rule that names `least`? */
export function appRoleMeets(role: AppRole, least: AppRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[least];
}

/** PB-D6 (a), "just the app": a guest meets none of the person's data in this build, whatever a rule names. A rule
 * that names `guest` reads (PB-5 will widen to it), and is held to `member` until then. */
export const APP_DATA_GUEST_RULE_HELD = true as const;

/** A collection's name: what `vf.data.collection(name)` takes and the route's `:name`. */
export const AppCollectionName = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
export type AppCollectionName = z.infer<typeof AppCollectionName>;

/** A row's id: a ULID minted by the service at add (Crockford base32, time-ordered). */
export const AppRowId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/);
export type AppRowId = z.infer<typeof AppRowId>;

/** The three fields the service writes on every row; an app may not write them. */
export const APP_ROW_RESERVED = ["id", "by", "at"] as const;

/** A row on the wire: the app's own fields, and who wrote it (`by`, the writer's id for this app, as `vf.me().id`
 * answers it) and when (`at`, ISO 8601, the add's clock). Fields merge per field across Macs: the later write wins. */
export const AppRow = z
  .object({
    id: AppRowId,
    by: z.string().min(1).max(64),
    at: z.string().datetime({ offset: true }),
  })
  .passthrough();
export type AppRow = z.infer<typeof AppRow>;

/** A list's page: the rows in order, and `next` when more follow (pass it back as `after`). */
export const AppDataPage = z
  .object({
    rows: z.array(AppRow).max(APP_DATA_LIMITS.PAGE_ROWS),
    next: z.string().min(1).max(512).optional(),
  })
  .passthrough();
export type AppDataPage = z.infer<typeof AppDataPage>;

/** What `DELETE /data/:name/:id` answers. */
export const AppDataRemoved = z.object({ removed: z.literal(true) }).passthrough();
export type AppDataRemoved = z.infer<typeof AppDataRemoved>;

/** `GET /me`: who is asking. The owner has an id (the same on every Mac, never the login itself), a name and a face
 * (an emoji, as `user.me` answers it); a guest is nameless and has no id. */
export const AppMe = z
  .object({
    id: z.string().min(1).max(64).optional(),
    name: z.string().max(256).optional(),
    face: z.string().max(64).optional(),
    role: AppRole,
  })
  .passthrough();
export type AppMe = z.infer<typeof AppMe>;

/** `GET /app`: the app as its page may know it, and which rooms stand for it. */
export const AppInfo = z
  .object({
    id: z.string().min(1).max(256),
    name: z.string().max(256).optional(),
    version: z.number().int().positive().optional(),
    rooms: z.record(AppRoom, AppRoomOn),
    /** The collections the page may call, as its manifest declares them. */
    collections: z.array(AppCollectionName).max(APP_DATA_LIMITS.COLLECTIONS),
  })
  .passthrough();
export type AppInfo = z.infer<typeof AppInfo>;

/** Every answer that is not a success has one shape (PB "The wire API"; the tolerant-reader law: honest states, never
 * blanks). The page sketch named five codes; PB-3 adds two it needed: NOT_FOUND (a row id that is not there) and
 * INVALID (a body or a query the door cannot read). */
export const APP_API_ERROR_CODES = [
  "REFUSED",
  "NOT_DECLARED",
  "NOT_SWITCHED_ON",
  "OVER_CAP",
  "UNAVAILABLE",
  "NOT_FOUND",
  "INVALID",
] as const;
export const AppApiErrorCode = z.enum(APP_API_ERROR_CODES);
export type AppApiErrorCode = z.infer<typeof AppApiErrorCode>;

/** The HTTP status each code answers with. */
export const APP_API_ERROR_STATUS: Record<AppApiErrorCode, number> = {
  REFUSED: 403,
  NOT_DECLARED: 404,
  NOT_SWITCHED_ON: 403,
  OVER_CAP: 429,
  UNAVAILABLE: 503,
  NOT_FOUND: 404,
  INVALID: 400,
};

/** The words a refusal's `state` uses, by code. A reader takes any string (a newer service may say more). */
export const APP_API_STATES = {
  /** REFUSED, room `who`: the door stamped no login. A missing login is nobody, never the owner. */
  NO_LOGIN: "no-login",
  /** REFUSED, room `who`: the device was removed from this account (item 406's refusal, at this door too). */
  REMOVED_DEVICE: "removed-device",
  /** REFUSED, room `app`: the request's `Origin` is not the app's own. */
  FOREIGN_PAGE: "foreign-page",
  /** REFUSED, room `app`: a write that names no `Origin` (a browser always names one on a write). */
  NO_ORIGIN: "no-origin",
  /** REFUSED, room `data`: the caller's role is below the collection's rule. */
  RULE: "rule",
  /** REFUSED, room `data`: a guest, who meets none of the person's data in this build (PB-D6 (a)). */
  GUEST: "guest",
  /** UNAVAILABLE: the service is still loading the app's document. */
  STARTING: "starting",
  /** UNAVAILABLE: the app's document could not be written to disk; nothing was changed. */
  STORAGE: "storage",
  /** UNAVAILABLE: the room is named by the wire and built by a later slice. */
  NOT_BUILT: "not-built",
  /** UNAVAILABLE: no app answers at this address any more (its serve is gone, or it was never this boot's). */
  NO_APP: "no-app",
  /** UNAVAILABLE, said by the library itself: the Mac did not answer at all. */
  UNREACHABLE: "unreachable",
} as const;

export const AppApiError = z
  .object({
    error: z
      .object({
        code: AppApiErrorCode,
        /** Which room refused: a data room, `who` (identity), or `app` (the app or the page itself). */
        room: z.union([AppRoom, z.literal("who"), z.literal("app")]),
        state: z.string().min(1).max(64).optional(),
        /** OVER_CAP: the bound's name (`ROW_BYTES`, `CALLS_PER_SECOND`, …); INVALID: what could not be read. */
        detail: z.string().max(256).optional(),
        /** Whether the same call may succeed later as it is (a rate, a document still loading). */
        retryable: z.boolean().optional(),
      })
      .passthrough(),
  })
  .passthrough();
export type AppApiError = z.infer<typeof AppApiError>;

/** One route of the wire API, as the door answers it and the library calls it. The briefing and the door are held to
 * this table by their tests. */
export interface AppApiRoute {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  room: AppRoom | "who" | "app";
  call: string;
}

export const APP_API_ROUTES: readonly AppApiRoute[] = [
  { method: "GET", path: "/me", room: "who", call: "vf.me()" },
  { method: "GET", path: "/app", room: "app", call: "vf.app()" },
  { method: "GET", path: "/data/:name", room: "data", call: "collection.list(query)" },
  { method: "GET", path: "/data/:name/:id", room: "data", call: "collection.get(id)" },
  { method: "POST", path: "/data/:name", room: "data", call: "collection.add(fields)" },
  { method: "PATCH", path: "/data/:name/:id", room: "data", call: "collection.update(id, patch)" },
  { method: "DELETE", path: "/data/:name/:id", room: "data", call: "collection.remove(id)" },
  { method: "GET", path: "/live", room: "data", call: "collection.watch(fn) · vf.status.on(fn)" },
];

/** A list query as the library sends it in the URL: `where` (equal values only, as JSON), `orderBy` (a field, or
 * `id`/`at`), `order`, `limit` (1…PAGE_ROWS) and `after` (a page's `next`). */
export const AppDataQuery = z
  .object({
    where: z.record(z.unknown()).optional(),
    orderBy: z.string().min(1).max(APP_DATA_LIMITS.FIELD_NAME_CHARS).optional(),
    order: z.enum(["asc", "desc"]).optional(),
    limit: z.number().int().min(1).max(APP_DATA_LIMITS.PAGE_ROWS).optional(),
    after: z.string().min(1).max(512).optional(),
  })
  .passthrough();
export type AppDataQuery = z.infer<typeof AppDataQuery>;

// ---- the live stream (`GET /live?c=<name>&c=<name>`, text/event-stream) ----

/** `event: hello` — the first event of every stream: the collections it will hear about (those asked for that the
 * caller may read), and each room's state. */
export const AppLiveHello = z
  .object({
    v: z.literal(1),
    collections: z.array(AppCollectionName).max(APP_DATA_LIMITS.LIVE_COLLECTIONS),
    rooms: z.record(AppRoom, AppRoomOn),
  })
  .passthrough();
export type AppLiveHello = z.infer<typeof AppLiveHello>;

/** `event: change` — a row was added, changed (`put`, with the row as it now reads) or removed (`delete`), here or on
 * another Mac of the person. A page that watches a query lists it again. */
export const AppLiveChange = z
  .object({
    collection: AppCollectionName,
    op: z.enum(["put", "delete"]),
    id: AppRowId,
    row: AppRow.optional(),
  })
  .passthrough();
export type AppLiveChange = z.infer<typeof AppLiveChange>;

/** `event: status` — a room's state moved (the document went unavailable, or came back). */
export const AppLiveStatus = z
  .object({
    room: z.union([AppRoom, z.literal("who"), z.literal("app")]),
    state: z.enum(["ok", "unavailable"]),
    detail: z.string().max(256).optional(),
  })
  .passthrough();
export type AppLiveStatus = z.infer<typeof AppLiveStatus>;

// ---- what the app declares (`vibefield.app.json`, read at every serve; PB-D10 (a)) ----

/** One collection's rule as a manifest writes it: who may read, who may write. Absent halves are `owner`. */
export const AppCollectionRule = z
  .object({
    read: AppRole.optional(),
    write: AppRole.optional(),
  })
  .passthrough();
export type AppCollectionRule = z.infer<typeof AppCollectionRule>;

/** The data half of `vibefield.app.json`: `uses` (the rooms) and `rules` (each collection, its rule). Every other
 * field is the app's or another reader's (`network` is made-app-network.ts's) and passes through. */
export const AppDataManifest = z
  .object({
    uses: z.array(z.string()).optional(),
    rules: z.record(z.unknown()).optional(),
  })
  .passthrough();
export type AppDataManifest = z.infer<typeof AppDataManifest>;

/** A manifest's data half as the service reads it: which rooms it names and each collection's rule, whole. */
export interface AppDataDeclaration {
  /** The rooms `uses` names that this wire knows, or null when the manifest has no readable `uses` (then a room is
   * declared by naming what it needs: data by `rules`). */
  uses: AppRoom[] | null;
  /** Each declared collection's rule, both halves filled (`owner` where the manifest named none). */
  collections: Record<string, { read: AppRole; write: AppRole }>;
  /** What the reader dropped, and why, so the publish tools can say it (a tolerant read, never a fatal one). */
  stripped: string[];
}

/** Read the data half of a `vibefield.app.json`. Tolerant (P3): a value that is not an object declares nothing; a
 * `uses` that is not a list of strings is read as absent; an unknown room is dropped and said; a collection whose name
 * the wire cannot carry, or past APP_DATA_LIMITS.COLLECTIONS, is dropped and said; a rule half that is not a role is
 * read as `owner` and said. */
export function readAppDataDeclaration(raw: unknown): AppDataDeclaration {
  const stripped: string[] = [];
  const collections: Record<string, { read: AppRole; write: AppRole }> = {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { uses: null, collections, stripped: ["manifest: not an object"] };
  }
  const record = raw as Record<string, unknown>;
  let uses: AppRoom[] | null = null;
  if (Array.isArray(record.uses)) {
    uses = [];
    for (const entry of record.uses) {
      const room = AppRoom.safeParse(entry);
      if (room.success) {
        if (!uses.includes(room.data)) uses.push(room.data);
      } else {
        stripped.push(`uses: ${JSON.stringify(entry)?.slice(0, 64) ?? "?"} is not a room`);
      }
    }
  } else if (record.uses !== undefined) {
    stripped.push("uses: not a list");
  }
  const rules = record.rules;
  if (
    rules !== undefined &&
    (rules === null || typeof rules !== "object" || Array.isArray(rules))
  ) {
    stripped.push("rules: not an object");
  } else if (rules !== undefined) {
    for (const [name, rule] of Object.entries(rules as Record<string, unknown>)) {
      if (!AppCollectionName.safeParse(name).success) {
        stripped.push(`rules: ${JSON.stringify(name).slice(0, 80)} is not a collection name`);
        continue;
      }
      if (Object.keys(collections).length >= APP_DATA_LIMITS.COLLECTIONS) {
        stripped.push(`rules: ${name} is past ${APP_DATA_LIMITS.COLLECTIONS} collections`);
        continue;
      }
      const halves =
        rule !== null && typeof rule === "object" && !Array.isArray(rule)
          ? (rule as Record<string, unknown>)
          : {};
      if (halves !== rule) stripped.push(`rules.${name}: not an object, read as owner only`);
      const half = (which: "read" | "write"): AppRole => {
        const value = halves[which];
        if (value === undefined) return "owner";
        const role = AppRole.safeParse(value);
        if (role.success) return role.data;
        stripped.push(`rules.${name}.${which}: not a role, read as owner`);
        return "owner";
      };
      collections[name] = { read: half("read"), write: half("write") };
    }
  }
  return { uses, collections, stripped };
}

/** Each room's standing for an app, from its declaration (PB-L10: data and identity come with every app; every other
 * room is off until its own slice and the person's yes). The data room stands when `uses` names it, or names nothing,
 * and at least one collection is declared. */
export function appRoomsOf(declaration: AppDataDeclaration): Record<AppRoom, AppRoomOn> {
  const named = (room: AppRoom): boolean => declaration.uses?.includes(room) === true;
  const dataDeclared =
    Object.keys(declaration.collections).length > 0 && (declaration.uses === null || named("data"));
  const rooms = {} as Record<AppRoom, AppRoomOn>;
  for (const room of APP_ROOMS) {
    if (room === "data") rooms[room] = dataDeclared ? "on" : "not-declared";
    else rooms[room] = named(room) ? "off" : "not-declared";
  }
  return rooms;
}
