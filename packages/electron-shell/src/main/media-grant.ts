import { IndexEndpointSet } from "@vibefield/contracts";

// HR-V5 (2026-11-28, S19.5) — A VIDEO'S ADDRESS IN THE PACKAGED APP, main's half. A video in Chat's thread plays in
// place from History's service's own asset route (S8): its address carries no credential, and a `<video>` cannot add
// one. So main adds the product window's grant to that window's media requests for the route, and to nothing else.
// The grant reaches main through the preload's one door (`vibefield.media.setGrant`); main never mints one, never
// asks the service and never imports it (wall R22). Bytes never pass through Node (EL2): the header rides Chromium's
// own request, and the service answers the window directly.
//
// Pure, like security-policy.ts: no Electron import, so the suite proves every refusal without Electron. security.ts
// installs the hook over `decideMediaGrant`; the door that holds the grant is `createMediaGrantDoor`.
//
// Why each rule (a loose filter leaks the grant to another origin, or opens the route to any page):
//  · `resourceType === "media"`: a video's or an audio's own fetches, never a script's (a page's fetch carries its
//    own credential when it has one);
//  · the request's webContents is the window that gave the grant: no other window, pane or page of the session;
//  · its origin equals the grant's origin exactly: the grant was minted for one listener of the service, and a
//    restarted service binds a new port (the window's next grant names it);
//  · its path is the asset route of a video: a member's 64-hex digest and `.mp4` or `.mov`, nothing else of the
//    service (a grant opens a session's pages too, and those are read by the window's client, never by a player);
//  · no `Authorization` is there already: a request that carries its own credential keeps it, never gains a second;
//  · the grant has not expired: an expired one is refused by the service anyway, and is never sent.
// The grant's value is never logged.

/** The asset route of a video the window plays by its address (S8): a member's digest and its extension, whole. */
export const MEDIA_ASSET_PATH = /^\/api\/assets\/[0-9a-f]{64}\.(?:mp4|mov)$/;

/** The hook's URL filter (S19.5): every request to the loopback address, any port; the decision does the rest. */
export const MEDIA_GRANT_URLS: readonly string[] = ["http://127.0.0.1/*"];

/** A grant as the window hands it over: the loopback origin it was minted for, the grant, when it expires (epoch
 * ms). The shape of `FieldMediaGrant` (field-app's `host.ts`). */
export interface MediaGrant {
  readonly origin: string;
  readonly grant: string;
  readonly expiresAt: number;
}

/** The one grant main holds, and the window that gave it. */
export interface HeldMediaGrant extends MediaGrant {
  readonly webContentsId: number;
}

/** What of a request the decision reads (Electron's `OnBeforeSendHeadersListenerDetails`, structurally). */
export interface MediaRequestDetails {
  readonly url: string;
  readonly resourceType: string;
  readonly webContentsId?: number | undefined;
  readonly requestHeaders: Readonly<Record<string, string>>;
}

/**
 * The request's headers with `Authorization: Rosetta-Grant <grant>` added, or null to leave the request as it is.
 * It adds the header only when ALL hold: the request is a media request; it comes from the webContents that gave the
 * grant; its origin is the grant's origin exactly; its path is a video's asset route; it carries no `Authorization`
 * (in any spelling); and the grant has not expired at `now`.
 */
export function decideMediaGrant(
  details: MediaRequestDetails,
  held: HeldMediaGrant | null,
  now: number,
): Record<string, string> | null {
  if (held === null) return null;
  if (details.resourceType !== "media") return null;
  if (details.webContentsId === undefined || details.webContentsId !== held.webContentsId)
    return null;
  if (!(now < held.expiresAt)) return null;
  let url: URL;
  try {
    url = new URL(details.url);
  } catch {
    return null;
  }
  if (url.origin !== held.origin) return null;
  if (!MEDIA_ASSET_PATH.test(url.pathname)) return null;
  for (const name of Object.keys(details.requestHeaders)) {
    if (name.toLowerCase() === "authorization") return null;
  }
  return { ...details.requestHeaders, Authorization: `Rosetta-Grant ${held.grant}` };
}

/** The service's loopback origin, exactly as a window's ticket names it: `http://127.0.0.1:<port>`, port 1–65535,
 * no path (the contracts' own grammar, `IndexEndpointSet.restUrl`). */
const LOOPBACK_ORIGIN = IndexEndpointSet.shape.restUrl;

/** A grant fit for a header: RFC 7235's token68 (the service's `<payload>.<mac>` in base64url is one), so no space,
 * comma, quote or line break can reach the header's value. */
const GRANT_TOKEN = /^[A-Za-z0-9._~+/-]+=*$/;

/** The longest grant the door takes; the service's grants are a few hundred characters. */
export const MEDIA_GRANT_MAX_CHARS = 4096;

/** Why the door refused what a window handed it. */
export type MediaGrantRefusal = "not-an-object" | "origin" | "grant" | "expires-at";

/** Read what a window hands the door: a grant, `null` (clear it), or a refusal. Only the three fields are kept. */
export function readMediaGrant(
  raw: unknown,
):
  | { readonly ok: true; readonly grant: MediaGrant | null }
  | { readonly ok: false; readonly refusal: MediaGrantRefusal } {
  if (raw === null) return { ok: true, grant: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, refusal: "not-an-object" };
  const { origin, grant, expiresAt } = raw as Record<string, unknown>;
  if (typeof origin !== "string" || !LOOPBACK_ORIGIN.safeParse(origin).success) {
    return { ok: false, refusal: "origin" };
  }
  if (
    typeof grant !== "string" ||
    grant.length > MEDIA_GRANT_MAX_CHARS ||
    !GRANT_TOKEN.test(grant)
  ) {
    return { ok: false, refusal: "grant" };
  }
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt) || expiresAt <= 0) {
    return { ok: false, refusal: "expires-at" };
  }
  return { ok: true, grant: { origin, grant, expiresAt } };
}

/** Main's one grant. A new one replaces it, whichever window gives it; a window's `null` clears it when that window
 * gave it (another window's `null` leaves it: that window held nothing). */
export class MediaGrantHolder {
  #held: HeldMediaGrant | null = null;

  held(): HeldMediaGrant | null {
    return this.#held;
  }

  hold(grant: MediaGrant, webContentsId: number): void {
    this.#held = { ...grant, webContentsId };
  }

  /** Clear the grant when this window gave it; true when one was cleared. */
  clear(webContentsId: number): boolean {
    if (this.#held === null || this.#held.webContentsId !== webContentsId) return false;
    this.#held = null;
    return true;
  }
}

/** The window a grant comes from, structurally an Electron `WebContents`: its id and the events that end the
 * document that gave the grant. */
export interface MediaGrantSender {
  readonly id: number;
  on(
    event: "did-start-navigation",
    listener: (details: {
      readonly isMainFrame: boolean;
      readonly isSameDocument: boolean;
    }) => void,
  ): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
}

export interface MediaGrantDoorOptions<Sender extends MediaGrantSender> {
  /** a window THIS shell registered as a product window (`WindowRegistry.owns`) */
  readonly owns: (sender: Sender) => boolean;
  readonly holder: MediaGrantHolder;
  /** told each refusal, with the sender's id and the reason, never the grant */
  readonly onRefused?: (webContentsId: number, refusal: MediaGrantRefusal | "sender") => void;
}

/**
 * The door's main half: what a window hands over is held, replaced or cleared. Only a registered product window may
 * hand one over; anything else is refused and changes nothing. The grant belongs to the document that gave it: when
 * that window's main frame starts another document (a reload, a replaced renderer), its renderer is gone or the
 * window is destroyed, the grant it gave is cleared, so a grant never outlives its page.
 */
export function createMediaGrantDoor<Sender extends MediaGrantSender>(
  opts: MediaGrantDoorOptions<Sender>,
): (sender: Sender, raw: unknown) => void {
  const watched = new WeakSet<Sender>();
  const watch = (sender: Sender): void => {
    if (watched.has(sender)) return;
    watched.add(sender);
    const id = sender.id;
    sender.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) opts.holder.clear(id);
    });
    sender.on("render-process-gone", () => opts.holder.clear(id));
    sender.on("destroyed", () => opts.holder.clear(id));
  };
  return (sender, raw) => {
    if (!opts.owns(sender)) {
      opts.onRefused?.(sender.id, "sender");
      return;
    }
    const read = readMediaGrant(raw);
    if (!read.ok) {
      opts.onRefused?.(sender.id, read.refusal);
      return;
    }
    if (read.grant === null) {
      opts.holder.clear(sender.id);
      return;
    }
    watch(sender);
    opts.holder.hold(read.grant, sender.id);
  };
}
