import { createHash } from "node:crypto";
import {
  APP_WINDOW,
  type AppInstallRefusal,
  type AppInstallState,
  type AppWindowBand,
  type AppWindowFrame,
  type AppWindowShare,
  type AppWindowVersions,
  appTargetKey,
  type ShareView,
  type ShellOpenAppWindowParams,
} from "@vibefield/contracts";
import { APP_ORIGIN } from "./app-origin";
import type { ShellMode } from "./modes";

// IN-2 (2026-12-03) — THE APP'S WINDOW'S RULES, PURE (app-windows.ts is their Electron wiring; the tests prove them
// without Electron). Each app has a partition of its own; its page stays on its own origin; a link out asks first;
// the strip stands on the page's colour with the ink that reads on it; the strip's view grows over the page only
// while something of ours stands there.

/** An app's or page's own persistent partition: the prefix and a digest of its key. Two never share storage, cookies
 * included (check C6/C7, 2026-12-03: two apps of one desktop shared cookies on one session), and the name spells no
 * id or URL. */
export function appPartitionOf(target: ShellOpenAppWindowParams["target"]): string {
  const digest = createHash("sha256").update(appTargetKey(target)).digest("hex").slice(0, 32);
  return `${APP_WINDOW.PARTITION_PREFIX}${digest}`;
}

/** What the page's own navigation may do: stay (its own origin), ask the person (an http(s) page elsewhere: "Open
 * ‹site› in your browser?"), or nothing at all (every other scheme). */
export type PageNavigation =
  | { kind: "stay" }
  | { kind: "ask"; url: string; host: string }
  | { kind: "refuse" };

export function decidePageNavigation(appUrl: string, target: string): PageNavigation {
  let app: URL;
  let next: URL;
  try {
    app = new URL(appUrl);
    next = new URL(target);
  } catch {
    return { kind: "refuse" };
  }
  if (next.origin === app.origin) return { kind: "stay" };
  if (next.protocol !== "https:" && next.protocol !== "http:") return { kind: "refuse" };
  if (next.username !== "" || next.password !== "") return { kind: "refuse" };
  return { kind: "ask", url: next.href, host: next.hostname };
}

/** A CSS colour as a page reports it (`theme-color`, a computed background) as the band: `#rrggbb` and the ink that
 * reads on it. A colour this rule cannot read, or a transparent one, is no band: the strip keeps the window's ground. */
export function bandOf(raw: string | null | undefined): AppWindowBand | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim().toLowerCase();
  let rgb: [number, number, number] | null = null;
  let alpha = 1;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex !== null) {
    const digits = hex[1] ?? "";
    const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
    rgb = [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [
      number,
      number,
      number,
    ];
  } else {
    const fn =
      /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(value);
    if (fn !== null) {
      rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
      const a = fn[4];
      if (a !== undefined) alpha = a.endsWith("%") ? Number(a.slice(0, -1)) / 100 : Number(a);
    }
  }
  if (rgb === null || rgb.some((c) => !Number.isFinite(c) || c < 0 || c > 255)) return undefined;
  if (!(alpha >= 0.99)) return undefined;
  const color = `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
  return { color, ink: inkOn(rgb) };
}

/** The ink that reads on a band: light on a dark page, dark on a light one, by WCAG's relative luminance (the
 * crossing where white and black read equally, 0.179). */
function inkOn([r, g, b]: [number, number, number]): "dark" | "light" {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return luminance > 0.179 ? "dark" : "light";
}

/** How tall the strip's view stands over the page: the strip alone; the whole window while a card, ⋯, the link-out
 * ask or a face stands; the strip and one line's room while a refusal is said. */
export function frameViewHeight(
  state: { overlay: boolean; ask: boolean; page: AppWindowFrame["page"]; refused: boolean },
  windowHeight: number,
): number {
  if (state.overlay || state.ask || state.page !== "shown") return windowHeight;
  if (state.refused) return Math.min(windowHeight, APP_WINDOW.STRIP_HEIGHT + 56);
  return APP_WINDOW.STRIP_HEIGHT;
}

/** What one window knows besides its open's facts. */
export interface AppWindowLive {
  page: AppWindowFrame["page"];
  band?: AppWindowBand | undefined;
  favorite?: boolean | undefined;
  share: AppWindowShare;
  install: AppInstallState;
  versionList?: AppWindowVersions | undefined;
  ask?: { host: string } | undefined;
  refused?: AppWindowFrame["refused"] | undefined;
  installRefusal?: AppInstallRefusal | undefined;
  /** the fetched picture (an app's dealt icon, or a page's preview), as a data URL */
  picture?: string | undefined;
}

/** The frame the strip draws: the open's facts and what the window knows now. IN-2 wiring (2026-12-04): an app's
 * picture is its dealt icon and a page's is its preview (R6); only a published app offers Versions… (a page has
 * none); the star stands wherever the open said whether it is one. */
export function frameOf(spec: ShellOpenAppWindowParams, live: AppWindowLive): AppWindowFrame {
  const kind = spec.target.kind;
  const favorite = live.favorite ?? spec.favorite?.on;
  return {
    kind,
    title: spec.title,
    desktop: spec.desktop,
    ...(spec.maker !== undefined ? { maker: spec.maker } : {}),
    ...(spec.day !== undefined ? { day: spec.day } : {}),
    ...(spec.ink !== undefined ? { ink: spec.ink } : {}),
    ...(live.picture !== undefined
      ? kind === "app"
        ? { picture: live.picture }
        : { preview: live.picture }
      : {}),
    ...(favorite !== undefined ? { favorite } : {}),
    page: live.page,
    ...(live.band !== undefined ? { band: live.band } : {}),
    share: live.share,
    install: live.install,
    versions: kind === "app" && spec.published !== undefined,
    ...(live.versionList !== undefined ? { versionList: live.versionList } : {}),
    ...(live.ask !== undefined ? { ask: live.ask } : {}),
    ...(live.refused !== undefined ? { refused: live.refused } : {}),
    ...(live.installRefusal !== undefined ? { installRefusal: live.installRefusal } : {}),
  };
}

/** A share as the door answers it (`ShareView`), as the card draws it: the fields the card needs and nothing of the
 * target's. */
export function windowShareOf(view: ShareView): AppWindowShare {
  return {
    state: view.state,
    ...(view.link !== undefined ? { link: view.link } : {}),
    ...(view.code !== undefined ? { code: view.code } : {}),
    ...(view.enableUrl !== undefined ? { enableUrl: view.enableUrl } : {}),
    ...(view.reason !== undefined ? { reason: view.reason } : {}),
    ...(view.text !== undefined ? { text: view.text } : {}),
  };
}

/** The versions' sheet: newest first, at most VERSIONS_SHOWN. */
export function versionListOf(answer: {
  current: number;
  versions: readonly AppWindowVersions["rows"][number][];
}): AppWindowVersions {
  const rows = [...answer.versions]
    .sort((a, b) => b.version - a.version)
    .slice(0, APP_WINDOW.VERSIONS_SHOWN);
  return { current: answer.current, rows };
}

/** A picture's bytes as the strip may draw them: a PNG, JPEG or WebP by its own first bytes (never the header's word
 * alone), within PICTURE_BYTES, as a `data:` URL; anything else is no picture (the fallback squircle stands). */
export function pictureDataUrl(bytes: Uint8Array): string | undefined {
  if (bytes.length === 0 || bytes.length > APP_WINDOW.PICTURE_BYTES) return undefined;
  const at = (i: number): number => bytes[i] ?? -1;
  const type =
    at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47
      ? "png"
      : at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff
        ? "jpeg"
        : at(0) === 0x52 &&
            at(1) === 0x49 &&
            at(2) === 0x46 &&
            at(3) === 0x46 &&
            at(8) === 0x57 &&
            at(9) === 0x45
          ? "webp"
          : undefined;
  if (type === undefined) return undefined;
  return `data:image/${type};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Bytes read from a response, refused past a bound: `add` answers false once the bound is passed. */
export class BoundedBytes {
  private readonly chunks: Uint8Array[] = [];
  private size = 0;
  constructor(private readonly limit: number) {}
  add(chunk: Uint8Array): boolean {
    this.size += chunk.length;
    if (this.size > this.limit) return false;
    this.chunks.push(chunk);
    return true;
  }
  bytes(): Uint8Array {
    return Buffer.concat(this.chunks);
  }
}

/** A window's place, as main remembers it per app. */
export interface AppWindowPlace {
  x: number;
  y: number;
  width: number;
  height: number;
  at: number;
}

/** The remembered places, read tolerantly: a place this rule cannot read is dropped, never the file. */
export function readPlaces(raw: unknown): Map<string, AppWindowPlace> {
  const out = new Map<string, AppWindowPlace>();
  if (typeof raw !== "object" || raw === null) return out;
  const places = (raw as { places?: unknown }).places;
  if (typeof places !== "object" || places === null) return out;
  for (const [key, value] of Object.entries(places as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const v = value as Record<string, unknown>;
    const nums = [v["x"], v["y"], v["width"], v["height"], v["at"]];
    if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) continue;
    const [x, y, width, height, at] = nums as number[];
    if ((width ?? 0) < APP_WINDOW.MIN_WIDTH || (height ?? 0) < APP_WINDOW.MIN_HEIGHT) continue;
    out.set(key, {
      x: Math.round(x ?? 0),
      y: Math.round(y ?? 0),
      width: Math.round(width ?? 0),
      height: Math.round(height ?? 0),
      at: at ?? 0,
    });
  }
  return out;
}

/** The places to write: the newest PLACES_MAX, the oldest forgotten. */
export function writablePlaces(places: ReadonlyMap<string, AppWindowPlace>): {
  v: 1;
  places: Record<string, AppWindowPlace>;
} {
  const kept = [...places.entries()]
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, APP_WINDOW.PLACES_MAX);
  return { v: 1, places: Object.fromEntries(kept) };
}

/** The bounds to open at: the remembered place when it still meets a display, else the first size, centred by the
 * window itself. */
export function openingBounds(
  place: AppWindowPlace | undefined,
  displays: readonly { x: number; y: number; width: number; height: number }[],
): { x?: number; y?: number; width: number; height: number } {
  if (place !== undefined) {
    const meets = displays.some(
      (d) =>
        place.x < d.x + d.width - 40 &&
        place.x + place.width > d.x + 40 &&
        place.y < d.y + d.height - 40 &&
        place.y + APP_WINDOW.STRIP_HEIGHT > d.y,
    );
    if (meets) return { x: place.x, y: place.y, width: place.width, height: place.height };
    return { width: place.width, height: place.height };
  }
  return { width: APP_WINDOW.FIRST_WIDTH, height: APP_WINDOW.FIRST_HEIGHT };
}

/** The strip's own document: the app's own origin in a build, the dev server in dev. */
export function stripDocumentUrl(mode: ShellMode, viteUrl: string): string {
  return mode === "dev"
    ? new URL("/app-window.html", viteUrl).href
    : `${APP_ORIGIN}/app-window.html`;
}
