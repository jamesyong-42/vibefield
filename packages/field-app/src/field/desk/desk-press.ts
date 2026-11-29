import { type CanvasEngine, type Entity, heldEntity, selectedEntities } from "@vibecook/ice";

// BP mend 4 (2026-11-29; the SDK's `BROWSER_PROFILES`: "A switch is the PERSON'S act alone") — THE PERSON'S PRESS ON
// THE BAR, as the host holds it. A kind's act runs from the selection bar (`ops.runMenuAction`) or from the bar in hand
// (`ops.useHeldTool`) when the person presses one of its choices there. Each such press is recorded here, for the
// objects it ran on (the selection's, or the object in hand), by their durable keys; a host service that only the person
// may move (a pane's browser profile: `choose`, `create`) is answered for a key only while that key holds a press, and
// each press answers ONE ask. So a kind may switch a pane in the act its press ran (New browser profile… makes one, then
// takes each other pane of the selection to it, once each), and never by a call of its own.
//  - A press lapses after PRESS_HOLDS_MS: main's make of a new profile is awaited inside it.
//  - Where the page says the window holds no activation from the person (`navigator.userActivation`: a script's click
//    is none), no press is recorded.
//  - The host's own badge list switches through the host's door, never a kind's: it needs no press here.

/** How long a press on the bar answers an ask (ms). */
export const PRESS_HOLDS_MS = 10_000;

const presses = new WeakMap<CanvasEngine, Map<string, number>>();

/** Whether the page holds the person's activation now: false only where the page says it holds none. */
const activated = (): boolean =>
  (globalThis.navigator as { userActivation?: { isActive?: boolean } } | undefined)?.userActivation
    ?.isActive !== false;

/** A press on the bar ran an act on `entities` (each by its key on the open board). */
export function pressOn(
  engine: CanvasEngine,
  entities: readonly Entity[],
  now: number = Date.now(),
): void {
  if (!activated()) return;
  const store = engine.docs.current()?.store;
  if (store === undefined) return;
  let held = presses.get(engine);
  if (held === undefined) {
    held = new Map();
    presses.set(engine, held);
  }
  for (const [key, until] of [...held]) if (until < now) held.delete(key);
  for (const e of entities) {
    const key = store.keyOf(e) as string | undefined;
    if (typeof key === "string") held.set(key, now + PRESS_HOLDS_MS);
  }
}

/** What the bar's press runs on: the selection (an act), or the object in hand (a tool in hand). */
export function pressedEntities(engine: CanvasEngine, of: "act" | "tool"): readonly Entity[] {
  if (of === "act") return selectedEntities(engine.world);
  const held = heldEntity(engine.world);
  return held === undefined ? [] : [held];
}

/** Whether `key` holds a press now; taken by the answer (one ask a press). */
export function takePress(engine: CanvasEngine, key: string, now: number = Date.now()): boolean {
  const held = presses.get(engine);
  const until = held?.get(key);
  if (held === undefined || until === undefined) return false;
  held.delete(key);
  return now <= until;
}
