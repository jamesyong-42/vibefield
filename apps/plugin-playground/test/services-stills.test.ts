// THE SERVICES A STILL LENDS (BP-S5a, 2026-11-27; src/services-stills.ts): a plugin's `playground/services.ts` answers, for a
// state, the services its stills are lent — a kind told something by its host (a browser pane, which browser profile's
// badge it wears) is drawn as told, and every state it names nothing for as it always was. Each lent service is counted
// where it is USED, so the row says what the kind read. No GPU: the reader and the lending alone (the Dawn suite draws the
// browser pane's `badge` state). Each row imports the module itself, so each says on its own when it is missing.
import { service, serviceKey } from "@vibecook/ice/desk";
import { describe, expect, it } from "vitest";

const load = () => import("../src/services-stills");

interface Told {
  badge(key: string): { readonly text: string; readonly color: string } | undefined;
  readonly name: string;
}
const TOLD = serviceKey<Told>("vendor.demo.told");

describe("playground/services.ts — the services a still lends, by state", () => {
  it("reads a plugin's services as a function of a state — anything else is services-invalid", async () => {
    const { readServicesModule, SERVICES_RELATIVE_PATH } = await load();
    expect(SERVICES_RELATIVE_PATH).toBe("playground/services.ts");
    const lend = (state: string) => (state === "worn" ? [] : []);
    const read = readServicesModule({ default: lend });
    expect(read.ok && read.services).toBe(lend);
    for (const bad of [{}, { default: {} }, { default: [] }, { default: "x" }]) {
      const no = readServicesModule(bad);
      expect(no.ok).toBe(false);
      if (!no.ok) {
        expect(no.code).toBe("services-invalid");
        expect(no.expected).toContain("(state) =>");
      }
    }
  });

  it("lends a state what the plugin names for it — none for another, nothing for a plugin with no file", async () => {
    const { lendFor } = await load();
    const told: Told = { badge: () => ({ text: "Work", color: "violet" }), name: "told" };
    const services = (state: string) => (state === "worn" ? [service(TOLD, told)] : []);
    expect(lendFor(services, "plain", () => {})).toEqual([]);
    expect(lendFor(undefined, "worn", () => {})).toEqual([]);
    const [entry, ...more] = lendFor(services, "worn", () => {});
    expect(more).toEqual([]);
    expect(entry?.key.name).toBe("vendor.demo.told");
  });

  it("counts a lent service where it is USED — a method called on it, never a field read — under its key's name", async () => {
    const { lendFor } = await load();
    const used: string[] = [];
    const told: Told = { badge: (key) => ({ text: key, color: "violet" }), name: "told" };
    const [entry] = lendFor(
      () => [service(TOLD, told)],
      "worn",
      (name) => used.push(name),
    );
    const value = entry?.value as Told;
    expect(value.name).toBe("told");
    expect(used).toEqual([]);
    // the method answers as the plugin's own does, its `this` the plugin's object
    expect(value.badge("peer-1")).toEqual({ text: "peer-1", color: "violet" });
    expect(used).toEqual(["vendor.demo.told"]);
  });

  it("refuses an answer that is no list of service(key, value) entries, naming the state", async () => {
    const { lendFor } = await load();
    expect(() =>
      lendFor(
        () => ({}) as never,
        "worn",
        () => {},
      ),
    ).toThrow(/no list for the state "worn"/);
    expect(() =>
      lendFor(
        () => [{ value: {} }] as never,
        "worn",
        () => {},
      ),
    ).toThrow(/lent "worn" something that is no service/);
    expect(() =>
      lendFor(
        () => [service(TOLD, null as never)],
        "worn",
        () => {},
      ),
    ).toThrow(/no service\(key, value\) entry/);
  });
});
