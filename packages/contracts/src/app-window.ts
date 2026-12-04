import { z } from "zod";
import { AppInstallRefusal, AppInstallState } from "./app-install";
import { AppTarget } from "./app-target";
import { ARTIFACT_LIMITS, ArtifactRootUrl } from "./artifacts";
import { AppVersion, AppVersionNumber, SHARE_STATES } from "./publish";
import { APP_WINDOW } from "./registries";

// IN-2 (2026-12-03; AW-D1…D8 (a), AT-D1 (b), IN-D2 (c)) — THE APP'S WINDOW ON THE MAC. Every open of an app or a page
// on a Mac is a window of its own: a strip 38 tall that is VibeField's (a view with its own narrow preload) and the
// thing's page under it, in a sandboxed view on its OWN partition (its storage apart from every other's), reaching it at
// its real HTTPS address through the page proxy (DS-9). Three seams:
//  - `shell.openAppWindow`: fieldd's internal provider call, made where it used to hand the browser the URL
//    (`artifact.open`'s reveal, `artifact.reveal`). fieldd validated the URL; it also names the thing and the facts its
//    frame shows. Main opens the window, or brings the open one forward with these facts.
//  - the frame (main → the strip's document, `APP_WINDOW.FRAME_CHANNEL`): everything the strip draws, whole each time.
//  - an act (the strip's document → main, `APP_WINDOW.ACT_CHANNEL`): a press, by name. The page itself sends nothing:
//    it has no preload.
// Words a person sees say Favorites and a star; the wire's `favorite` is Keep renamed (AW-D7 (a)) and calls the mark
// door by target (`artifact.mark {target, kept}`). No URL of the page's, no credential and no path rides the frame: a
// picture rides it as the bytes main fetched (a `data:` URL), never as an address.
//
// IN-2 wiring (2026-12-04): the thing is the track's one `AppTarget` (app-target.ts), and one window, one partition and
// one remembered place are keyed by its one spelling, `appTargetKey` (the installer's key too, so an installed app
// keeps its window's storage and place); the frame takes the installer's `AppInstallState` whole, Share's `ShareView` states, a published app's versions and the
// thing's own picture.

const Title = z.string().min(1).max(APP_WINDOW.TITLE_CHARS);
const Words = z.string().min(1).max(APP_WINDOW.WORDS_CHARS);

/** An https address a picture is fetched from (an app's dealt icon, a page's preview): fieldd's, from the row. */
const PictureAddress = z
  .string()
  .max(ARTIFACT_LIMITS.URL_CHARS)
  .refine((raw) => {
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && url.username === "" && url.password === "";
    } catch {
      return false;
    }
  }, "an https address");

/** A picture as the strip receives it: the bytes main fetched, as a `data:` URL of a PNG, JPEG or WebP. */
const PictureData = z
  .string()
  .max(APP_WINDOW.PICTURE_DATA_CHARS)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/);

/** `shell.openAppWindow`'s params. `target` is the app or page; `device` the desktop that serves it (the roster's id),
 * which routes and is never shown. `url` is its root HTTPS address as fieldd validated it (AH §6's root rule; the host
 * is that desktop's MagicDNS name). `desktop` is the name its frame says ("Mac mini", "This Mac"); `maker` the agent's
 * label; `day` when it was made (epoch ms); `ink` its project's ink for the fallback icon. `favorite` is whether it is
 * one now (the star, for both kinds). `icon` is an app's dealt picture's address and `preview` a page's preview's
 * (fieldd derives each from the row: `artifactDealtIconUrl`, `madeAppPreviewUrl`); main fetches them. `published` is
 * present only on a published app: it has versions. */
export const ShellOpenAppWindowParams = z
  .object({
    target: AppTarget,
    device: z.string().min(1).max(256),
    url: ArtifactRootUrl,
    title: Title,
    desktop: Words,
    maker: Words.optional(),
    day: z.number().int().nonnegative().optional(),
    ink: z.number().int().nonnegative().optional(),
    favorite: z.object({ on: z.boolean() }).passthrough().optional(),
    icon: PictureAddress.optional(),
    preview: PictureAddress.optional(),
    published: z
      .object({ version: AppVersionNumber, versions: z.number().int().nonnegative() })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type ShellOpenAppWindowParams = z.infer<typeof ShellOpenAppWindowParams>;

export const ShellOpenAppWindowResult = z.object({ opened: z.literal(true) }).passthrough();
export type ShellOpenAppWindowResult = z.infer<typeof ShellOpenAppWindowResult>;

/** What the page under the strip is doing:
 *  - opening: asked for, not drawn yet ("Opening on ‹desktop›…" after a beat);
 *  - shown: the page is up;
 *  - unreachable: its desktop did not answer (the page could not load, the proxy refused its tunnel);
 *  - offline: VibeField's own network is not up on this Mac (no node, or fieldd out of reach), so nothing was asked. */
export const APP_WINDOW_PAGE_STATES = ["opening", "shown", "unreachable", "offline"] as const;
export const AppWindowPageState = z.enum(APP_WINDOW_PAGE_STATES);
export type AppWindowPageState = z.infer<typeof AppWindowPageState>;

/** Share, as the card draws it (AW-D1, AW-D4, AW-D5 (a)): Publish and Share's `ShareView` (PB-2), the fields the card
 * needs, and `unready` while that door does not answer on this desktop (an older fieldd). Each state and reason has
 * its words in DESIGN.md §9 "Share's words". `code` is the text the QR encodes; the window draws it. */
export const APP_WINDOW_SHARE_STATES = ["unready", ...SHARE_STATES] as const;
export const AppWindowShare = z
  .object({
    state: z.enum(APP_WINDOW_SHARE_STATES).catch("unavailable"),
    link: z.string().min(1).max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    code: z.string().min(1).max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    enableUrl: z.string().min(1).max(ARTIFACT_LIMITS.URL_CHARS).optional(),
    reason: z.string().min(1).max(64).optional(),
    text: z.string().min(1).max(ARTIFACT_LIMITS.ERROR_CHARS).optional(),
  })
  .passthrough();
export type AppWindowShare = z.infer<typeof AppWindowShare>;

/** A published app's versions, while its sheet stands (PB-1): the one on show and the kept ones, newest first. */
export const AppWindowVersions = z
  .object({
    current: AppVersionNumber,
    rows: z.array(AppVersion).max(APP_WINDOW.VERSIONS_SHOWN),
    /** a press waiting on its answer: the version being shown or dropped */
    busy: AppVersionNumber.optional(),
  })
  .passthrough();
export type AppWindowVersions = z.infer<typeof AppWindowVersions>;

/** The band the strip stands on (AW-D3 (a)): the page's own colour, `#rrggbb`, and the ink that reads on it (AW-D8
 * (a)). Absent until the page has painted: the strip stands on the window's own ground. */
export const AppWindowBand = z
  .object({
    color: z.string().regex(/^#[0-9a-f]{6}$/),
    ink: z.enum(["dark", "light"]),
  })
  .passthrough();
export type AppWindowBand = z.infer<typeof AppWindowBand>;

/** The frame, main → the strip, whole each time.
 *  - kind: an app (its dealt icon) or a page (its preview on the card, the fallback squircle in the strip; R6).
 *  - picture: an app's dealt icon; preview: a page's preview. Absent until main has fetched it: the fallback squircle.
 *  - favorite: whether the star is on (absent: no star, where the mark door is not reached).
 *  - install: the installer's state for this thing, whole (`unavailable` with `platform` or `build`: ⋯ has no row). A
 *    page's is always `unavailable` with `page` (AP-7b: a page is never installed), and its ⋯ has no row whatever it
 *    says.
 *  - versions: whether ⋯ offers Versions… (a published app); versionList: the sheet's rows while it stands.
 *  - refused: the act that just failed, for its one line; installRefusal says why an install or a removal did nothing.
 *  - ask: a link out waiting for the person. */
export const AppWindowFrame = z
  .object({
    kind: z.enum(["app", "page"]),
    title: Title,
    desktop: Words,
    maker: Words.optional(),
    day: z.number().int().nonnegative().optional(),
    ink: z.number().int().nonnegative().optional(),
    picture: PictureData.optional(),
    preview: PictureData.optional(),
    favorite: z.boolean().optional(),
    page: AppWindowPageState,
    band: AppWindowBand.optional(),
    share: AppWindowShare,
    install: AppInstallState,
    versions: z.boolean(),
    versionList: AppWindowVersions.optional(),
    ask: z
      .object({ host: z.string().min(1).max(253) })
      .passthrough()
      .optional(),
    refused: z
      .enum(["favorite", "share", "install", "remove", "open", "versions", "version"])
      .optional(),
    installRefusal: AppInstallRefusal.optional(),
  })
  .passthrough();
export type AppWindowFrame = z.infer<typeof AppWindowFrame>;

/** A press in the strip, by name (the strip's document → main). `overlay` says the card, ⋯'s menu, the versions'
 * sheet or the ask stands (main grows the strip's view over the page while one does, and shrinks it back). Each name
 * is in `APP_WINDOW_ACTS`, held equal by the shell's test. */
export const AppWindowAct = z.discriminatedUnion("act", [
  z.object({ act: z.literal("favorite"), on: z.boolean() }).passthrough(),
  z.object({ act: z.literal("reload") }).passthrough(),
  z.object({ act: z.literal("retry") }).passthrough(),
  z.object({ act: z.literal("versions") }).passthrough(),
  z.object({ act: z.literal("version-show"), version: AppVersionNumber }).passthrough(),
  z.object({ act: z.literal("version-drop"), version: AppVersionNumber }).passthrough(),
  z.object({ act: z.literal("browser") }).passthrough(),
  z.object({ act: z.literal("install") }).passthrough(),
  z.object({ act: z.literal("remove") }).passthrough(),
  z.object({ act: z.literal("share") }).passthrough(),
  z.object({ act: z.literal("share-stop") }).passthrough(),
  z.object({ act: z.literal("share-allow") }).passthrough(),
  z.object({ act: z.literal("copy-link") }).passthrough(),
  z.object({ act: z.literal("send") }).passthrough(),
  z.object({ act: z.literal("ask"), open: z.boolean() }).passthrough(),
  z.object({ act: z.literal("overlay"), open: z.boolean() }).passthrough(),
]);
export type AppWindowAct = z.infer<typeof AppWindowAct>;
