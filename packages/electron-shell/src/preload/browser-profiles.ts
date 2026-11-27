import { type BrowserProfiles, BrowserProfiles as ListSchema } from "@vibefield/contracts";

/** BP-S3 (2026-11-27) — the browser profiles' changed event, as the page hears it: main sends the whole list to every
 * window of the user after each change it wrote, and this parses it before any subscriber has it. A malformed one is
 * dropped and said (its issue count, never its text). It keeps no last value: a page reads the list by the door's list
 * and hears what changes after, so a list read after a fault is never shadowed by an older one. */
export class PreloadBrowserProfilesBridge {
  private readonly handlers = new Set<(list: BrowserProfiles) => void>();

  constructor(private readonly onRejected: (issueCount: number) => void) {}

  accept(raw: unknown): void {
    const parsed = ListSchema.safeParse(raw);
    if (!parsed.success) {
      this.onRejected(parsed.error.issues.length);
      return;
    }
    for (const handler of this.handlers) handler(parsed.data);
  }

  subscribe(handler: (list: BrowserProfiles) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }
}
