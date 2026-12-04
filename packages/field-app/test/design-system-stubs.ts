import { createElement, type ReactElement } from "react";

// The catalog page's two test aids (GP-7, 2026-12-03), shared by the files that mount the SHIPPING DesignSystemPage
// with sections stubbed (design-system-shell.test.tsx, item 213 (2); design-system-theme.test.tsx, GP-7) and by
// design-system.test.tsx, which mounts the sections themselves.

/** A `vi.mock` factory for one section: its export draws a bare `<section>` with the id its own `<Section>` carries
 * (the page's NAV_ITEMS id) and nothing else, never a copy of a section's markup, classes, words or CSS
 * (docs/UI_SYSTEM.md, Catalog fidelity). Reached through `vi.hoisted`, since `vi.mock` runs before the file's imports. */
export function stub(name: string, id: string): () => Promise<Record<string, () => ReactElement>> {
  return async () => ({ [name]: () => createElement("section", { id }) });
}

/** The IntersectionObserver happy-dom lacks: the page observes its sections to light its nav, and sees none. */
export class TestIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0];
  disconnect(): void {}
  observe(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  unobserve(): void {}
}
