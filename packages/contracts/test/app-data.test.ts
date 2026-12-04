import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  APP_API_ERROR_CODES,
  APP_API_ERROR_STATUS,
  APP_API_ROUTES,
  APP_DATA_LIMITS,
  APP_ROOMS,
  AppApiError,
  AppRow,
  appRoleMeets,
  appRoomsOf,
  readAppDataDeclaration,
} from "../src/app-data";
import { ServeAppApi, ServeConfig } from "../src/mgmt";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as unknown;

describe("PB-3 — what an app declares (`vibefield.app.json`'s data half)", () => {
  it("reads the golden manifest: its rooms, and each collection's rule with absent halves as owner", () => {
    const read = readAppDataDeclaration(fixture("app-data-manifest.valid.json"));
    expect(read.uses).toEqual(["data", "ai"]);
    expect(read.collections).toEqual({
      trips: { read: "member", write: "owner" },
      notes: { read: "owner", write: "owner" },
    });
    expect(read.stripped).toEqual([]);
  });

  it("reads a hostile manifest tolerantly and says what it dropped", () => {
    expect(readAppDataDeclaration(null)).toEqual({
      uses: null,
      collections: {},
      stripped: ["manifest: not an object"],
    });
    const read = readAppDataDeclaration({
      uses: ["data", "telepathy", 7, "data"],
      rules: {
        trips: "everyone",
        "../etc": { read: "guest" },
        notes: { read: "admin", write: "guest" },
      },
    });
    expect(read.uses).toEqual(["data"]);
    expect(read.collections).toEqual({
      trips: { read: "owner", write: "owner" },
      notes: { read: "owner", write: "guest" },
    });
    expect(read.stripped).toHaveLength(5);
    expect(readAppDataDeclaration({ uses: "data", rules: [] }).stripped).toEqual([
      "uses: not a list",
      "rules: not an object",
    ]);
  });

  it("reads no more than COLLECTIONS collections", () => {
    const rules: Record<string, unknown> = {};
    for (let i = 0; i < APP_DATA_LIMITS.COLLECTIONS + 3; i += 1) rules[`c${i}`] = {};
    const read = readAppDataDeclaration({ rules });
    expect(Object.keys(read.collections)).toHaveLength(APP_DATA_LIMITS.COLLECTIONS);
    expect(read.stripped).toHaveLength(3);
  });

  it("stands the data room only when a collection is declared and `uses` names data or nothing", () => {
    const rooms = (raw: unknown) => appRoomsOf(readAppDataDeclaration(raw));
    expect(rooms({ rules: { trips: {} } }).data).toBe("on");
    expect(rooms({ uses: ["data"], rules: { trips: {} } }).data).toBe("on");
    // asking never widens (PB-L11): rules with a `uses` that leaves data out declare nothing
    expect(rooms({ uses: ["ai"], rules: { trips: {} } }).data).toBe("not-declared");
    expect(rooms({ uses: ["data"] }).data).toBe("not-declared");
    const named = rooms({ uses: ["ai", "notify"] });
    expect(named.ai).toBe("off");
    expect(named.notify).toBe("off");
    expect(named.files).toBe("not-declared");
    expect(Object.keys(rooms({}))).toEqual([...APP_ROOMS]);
  });

  it("orders the roles: a rule names the least role it admits", () => {
    expect(appRoleMeets("owner", "owner")).toBe(true);
    expect(appRoleMeets("owner", "guest")).toBe(true);
    expect(appRoleMeets("member", "owner")).toBe(false);
    expect(appRoleMeets("member", "member")).toBe(true);
    expect(appRoleMeets("guest", "member")).toBe(false);
    expect(appRoleMeets("guest", "guest")).toBe(true);
  });
});

describe("PB-3 — the wire's shapes", () => {
  it("a row carries the three fields the service writes, and the app's own beside them", () => {
    const row = AppRow.parse(fixture("app-api-row.valid.json"));
    expect(row.city).toBe("Osaka");
    expect(AppRow.safeParse({ ...row, id: "not-a-ulid" }).success).toBe(false);
    expect(AppRow.safeParse({ ...row, at: "yesterday" }).success).toBe(false);
    const { by: _by, ...nobody } = row;
    expect(AppRow.safeParse(nobody).success).toBe(false);
  });

  it("every error code has its HTTP status, and a newer state still reads", () => {
    for (const code of APP_API_ERROR_CODES) expect(APP_API_ERROR_STATUS[code]).toBeGreaterThan(399);
    expect(
      AppApiError.safeParse({ error: { code: "REFUSED", room: "who", state: "a-word-from-later" } })
        .success,
    ).toBe(true);
    expect(AppApiError.safeParse({ error: { code: "TEAPOT", room: "who" } }).success).toBe(false);
  });

  it("names each route once, in a room the wire knows", () => {
    const keys = APP_API_ROUTES.map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const route of APP_API_ROUTES) {
      expect([...APP_ROOMS, "who", "app"]).toContain(route.room);
      expect(route.path.startsWith("/")).toBe(true);
    }
  });
});

describe("PB-3 — the app API route rides ServeConfig (the floor's seam)", () => {
  it("takes a loopback port and a secret on a made app's serve", () => {
    const parsed = ServeConfig.parse(fixture("serve-config.app-api.json"));
    expect(parsed.appApi?.targetPort).toBe(52811);
  });

  it("refuses a secret the floor would refuse, before the floor sees it", () => {
    const ok = { targetPort: 52811, pathSecret: "p.app_1.Zq3vTq0xk2W9yR5u" };
    expect(ServeAppApi.safeParse(ok).success).toBe(true);
    expect(ServeAppApi.safeParse({ ...ok, pathSecret: "short" }).success).toBe(false);
    expect(ServeAppApi.safeParse({ ...ok, pathSecret: "p.app_1/../../t/secret00" }).success).toBe(
      false,
    );
    expect(ServeAppApi.safeParse({ ...ok, targetPort: 0 }).success).toBe(false);
  });
});
