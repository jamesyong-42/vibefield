import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SERVED_TOOLS } from "../gen/tools";
import { DEVICE_LIMITS, DeviceInfo, DeviceSlice } from "../src/devices";
import {
  CanvasListOutput,
  IntentListValue,
  IntentOpenValue,
  OBJECT_FACTS,
  OBJECT_HOME_LIMITS,
  ObjectLivesOn,
} from "../src/objects";

// WO-4 (2026-11-27) — where an object lives, named. A home names its desktop by the STABLE id (fieldd's
// `localDeviceId`), and the roster carried only the mesh id, so a desktop publishes its stable id on its slice and the
// roster copies it into the row: the window maps a home to a desktop's name and whether it is online. An agent's list
// says the same of an object that lives on another desktop (`livesOn`), and its tools refuse to work it there with the
// desk room's fact `elsewhere`.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const golden = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as Record<string, unknown>;

const STABLE = "local-5d0a3c1e-8f2b-4c6d-9e7a-1b2c3d4e5f60";

describe("a desktop's stable id on its slice and its row (WO-4)", () => {
  it("carries the stable id a home names, on the slice it publishes and the row the roster makes of it", () => {
    expect(DeviceSlice.parse(golden("device-slice.home.json")).localDeviceId).toBe(STABLE);
    expect(DeviceInfo.parse(golden("device-info.home.json")).localDeviceId).toBe(STABLE);
    // the same bound a home's device has: whatever a home can name, a row can carry
    expect(DEVICE_LIMITS.LOCAL_ID_CHARS).toBe(OBJECT_HOME_LIMITS.DEVICE_CHARS);
    // an older peer's slice, and its row, say none
    expect(DeviceSlice.parse(golden("device-slice.valid.json")).localDeviceId).toBeUndefined();
    expect(DeviceInfo.parse(golden("device-info.valid.json")).localDeviceId).toBeUndefined();
  });

  it("drops a malformed stable id ALONE, never the slice or the row", () => {
    const slice = golden("device-slice.home.json");
    const row = golden("device-info.home.json");
    for (const localDeviceId of [7, "", "x".repeat(DEVICE_LIMITS.LOCAL_ID_CHARS + 1), null, {}]) {
      const parsedSlice = DeviceSlice.safeParse({ ...slice, localDeviceId });
      expect(parsedSlice.success, JSON.stringify(localDeviceId)).toBe(true);
      expect(parsedSlice.data?.localDeviceId).toBeUndefined();
      expect(parsedSlice.data?.capabilities.docHost).toBe(true);
      const parsedRow = DeviceInfo.safeParse({ ...row, localDeviceId });
      expect(parsedRow.success, JSON.stringify(localDeviceId)).toBe(true);
      expect(parsedRow.data?.localDeviceId).toBeUndefined();
      expect(parsedRow.data?.name).toBe("Studio Mac");
    }
  });
});

describe("an object that lives on another desktop, as an agent's list says it (WO-4)", () => {
  it("names the desktop it lives on in the window's list: its stable id, its name, whether it is online", () => {
    const fixture = golden("intent-list-value.elsewhere.json");
    const value = IntentListValue.parse(fixture);
    const [pane, note] = value.objects;
    expect(pane?.livesOn).toEqual({ device: STABLE, name: "Studio Mac", online: true });
    // an object that lives here, or everywhere, says nothing of where
    expect(note?.livesOn).toBeUndefined();
    // a window that says a desktop it cannot name is not read: fieldd refuses the answer, never guesses
    const objects = fixture.objects as Record<string, unknown>[];
    const unnamed = { ...objects[0], livesOn: { device: STABLE, online: true } };
    expect(IntentListValue.safeParse({ objects: [unnamed] }).success).toBe(false);
  });

  it("carries it on to the agent's list, and on the window's open answer", () => {
    const livesOn = { device: STABLE, name: "Studio Mac", online: false };
    const listed = CanvasListOutput.parse({
      objects: [
        {
          ref: "vf:obj/7hk2qx4m",
          kind: "vibefield.browser-pane",
          title: "Browser pane",
          agents: [],
          livesOn,
        },
      ],
    });
    expect(listed.objects[0]?.livesOn).toEqual(livesOn);
    const open = {
      kind: "vibefield.browser-pane",
      title: "Browser pane",
      now: null,
      heldByUser: false,
      onScreen: true,
    };
    expect(IntentOpenValue.parse({ ...open, livesOn }).livesOn).toEqual(livesOn);
    // neither carries a desktop it cannot say is online or not
    const { online: _online, ...unsaid } = livesOn;
    expect(IntentOpenValue.safeParse({ ...open, livesOn: unsaid }).success).toBe(false);
    expect(
      CanvasListOutput.safeParse({
        objects: [{ ...listed.objects[0], livesOn: unsaid }],
      }).success,
    ).toBe(false);
  });

  it("refuses a desktop it cannot name: no stable id, no name, or a name past the roster's bound", () => {
    expect(ObjectLivesOn.safeParse({ device: "", name: "Studio Mac", online: true }).success).toBe(
      false,
    );
    expect(ObjectLivesOn.safeParse({ device: STABLE, name: "", online: true }).success).toBe(false);
    expect(
      ObjectLivesOn.safeParse({
        device: STABLE,
        name: "n".repeat(DEVICE_LIMITS.NAME_CHARS + 1),
        online: true,
      }).success,
    ).toBe(false);
    expect(ObjectLivesOn.safeParse({ device: STABLE, name: "Studio Mac" }).success).toBe(false);
  });

  it("names elsewhere among the desk room's facts: the refusal of a tool asked to work it from here", () => {
    const facts: readonly string[] = OBJECT_FACTS;
    expect(facts).toContain("elsewhere");
  });

  it("tells the model, in canvas_list's served schema and words, where an object that lives elsewhere lives", () => {
    const row = SERVED_TOOLS.find((tool) => tool.name === "canvas_list");
    const output = row?.outputSchema as {
      properties: { objects: { items: { properties: Record<string, unknown> } } };
    };
    expect(Object.keys(output.properties.objects.items.properties)).toContain("livesOn");
    expect(row?.description).toContain("livesOn");
  });
});
