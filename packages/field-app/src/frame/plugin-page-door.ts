// WHAT THE FRAME LENDS THE DESK: ONE PLUGIN'S PAGE IN PLUGINS… (BP mend 2, 2026-11-28; DESIGN.md §8 "A pane's browser
// profile", "Its list"; §8 "Plugins — the frame's second popup", "Its doors"). The badge's list ends in Browser
// settings…, which opens the Browser's page in Plugins…. The popup is the frame's, and ChromeLayer's `openPlugins` is
// its one way in (MK-4b), so the frame publishes this door from there and the desk's host (CanvasStage, which knows
// whose kind a pane is) runs it. It has the same module-store shape as `system-control-door.ts`, for the same reason:
// the publisher and the reader sit in two siblings of the field, and a prop drilled between them would make the field a
// second owner of the popup. One verb and no state. This file hands the frame nothing itself.

/** The frame's side: open Plugins… on plugin `plugin`'s page. */
export type PluginPageOpener = (plugin: string) => void;

let opener: PluginPageOpener | null = null;

/** The frame publishes its way in while it stands; the answer takes it back (only if it is still the one standing). */
export function publishPluginPageDoor(next: PluginPageOpener): () => void {
  opener = next;
  return () => {
    if (opener === next) opener = null;
  };
}

/** The desk's side: open Plugins… on `plugin`'s page. False: no frame has published its way in. */
export function openPluginPage(plugin: string): boolean {
  if (opener === null) return false;
  opener(plugin);
  return true;
}

/** Test seam. */
export function resetPluginPageDoorForTest(): void {
  opener = null;
}
