// The services a still lends a state (apps/plugin-playground `src/services-stills.ts`, BP-S5a's door). WO-5 (2026-11-27):
// the `covered` state is a phone on a desktop it does not live on (DESIGN.md §8 "An object that lives on another desktop"),
// so its still is lent the desk's homes (`DESK_HOMES`) saying so: it lives on the Mac mini, which is online. Every other
// state is lent nothing, and is drawn as it always was.
//
// Authoring-time only: this directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
import { DESK_HOMES, type DeskHomes, service } from "@vibefield/plugin-sdk/desk";

/** Where the covered phone lives, as the roster names it. */
export const COVERED_HOME = { device: "fixture-mac-mini", name: "Mac mini", online: true } as const;

/** The desk's homes on a desktop the phone does not live on: it lives on the Mac mini, and nothing of it is kept here. */
export const elsewhereHomes: DeskHomes = {
  livesHere: () => false,
  homeOf: () => COVERED_HOME,
  homeProps: () => undefined,
  setHomeProps: async () => {
    throw new Error("the phone does not live on this desktop");
  },
  subscribe: () => () => {},
};

export default (state: string) =>
  state === "covered" ? [service(DESK_HOMES, elsewhereHomes)] : [];
