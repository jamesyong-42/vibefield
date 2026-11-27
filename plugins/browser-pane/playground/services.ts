// The services a still lends a state (apps/plugin-playground `src/services-stills.ts`, BP-S5a's door).
//
// WO-5 (2026-11-27): the `covered` state is a pane on a desktop it does not live on (DESIGN.md §8 "An object that lives on
// another desktop"), so its still is lent the desk's homes (`DESK_HOMES`) saying so: it lives on the Mac mini, which is
// online.
//
// BP-S5a (2026-11-27): a pane is TOLD which browser profile's badge it wears, by its host (`PANE_BADGES`, by its durable key
// — the profile is kept on its Mac, off the board), so a state cannot say it in its props. The `badge` state's pane wears
// "Work" in violet (DESIGN.md §2.11's first light).
//
// Every other state is lent nothing, and is drawn as it always was. Authoring-time only, as states.ts and live.ts are: this
// directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
import { DESK_HOMES, type DeskHomes, service } from "@vibefield/plugin-sdk/desk";
import { PANE_BADGES } from "../src/head";

/** Where the covered pane lives, as the roster names it. */
export const COVERED_HOME = { device: "fixture-mac-mini", name: "Mac mini", online: true } as const;

/** The desk's homes on a desktop the pane does not live on: it lives on the Mac mini, and nothing of it is kept here. */
export const elsewhereHomes: DeskHomes = {
  livesHere: () => false,
  homeOf: () => COVERED_HOME,
  homeProps: () => undefined,
  setHomeProps: async () => {
    throw new Error("the pane does not live on this desktop");
  },
  subscribe: () => () => {},
};

export default (state: string) =>
  state === "covered"
    ? [service(DESK_HOMES, elsewhereHomes)]
    : state === "badge"
      ? [service(PANE_BADGES, { badge: () => ({ text: "Work", color: "violet" }) })]
      : [];
