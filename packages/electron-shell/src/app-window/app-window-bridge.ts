import { APP_WINDOW_ACTS } from "@vibefield/contracts/registries";

// IN-2 (2026-12-03) — the strip's preload bridge, apart from Electron so its tests need none. It stays free of the
// schemas (the strip's document parses each frame with contracts' own, and main parses each press whole), so the
// preload is a few lines: a frame main sent is passed on, the newest kept for a listener that comes after it; a press
// is passed back only when it is an object naming one of the contract's presses, so the page can say nothing else.

const ACTS: ReadonlySet<string> = new Set(APP_WINDOW_ACTS);

export class AppWindowPreloadBridge {
  private readonly listeners = new Set<(frame: unknown) => void>();
  private last: object | null = null;

  constructor(private readonly send: (act: object) => void) {}

  accept(raw: unknown): void {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    this.last = raw;
    for (const listener of this.listeners) listener(raw);
  }

  subscribe(listener: (frame: unknown) => void): () => void {
    this.listeners.add(listener);
    if (this.last !== null) listener(this.last);
    return () => {
      this.listeners.delete(listener);
    };
  }

  act(raw: unknown): void {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    const name = (raw as { act?: unknown }).act;
    if (typeof name === "string" && ACTS.has(name)) this.send(raw);
  }
}
