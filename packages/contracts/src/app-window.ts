import { z } from "zod";
import { ArtifactId, ArtifactRootUrl, MadeAppFoldKey, MadeAppId } from "./artifacts";
import { APP_WINDOW } from "./registries";

// IN-2 (2026-12-03; AW-D1…D8 (a), AT-D1 (b), IN-D2 (c)) — THE APP'S WINDOW ON THE MAC. Every open of an app on a Mac is
// a window of its own: a strip 38 tall that is VibeField's (a view with its own narrow preload) and the app's page under
// it, in a sandboxed view on the app's OWN partition (its storage apart from every other app's), reaching the app at its
// real HTTPS address through the page proxy (DS-9). Three seams:
//  - `shell.openAppWindow`: fieldd's internal provider call, made where it used to hand the browser the app's URL
//    (`artifact.open`'s reveal, `artifact.reveal`). fieldd validated the URL; it also names the app and the facts its
//    frame shows. Main opens the window, or brings the open one forward with these facts.
//  - the frame (main → the strip's document, `APP_WINDOW.FRAME_CHANNEL`): everything the strip draws, whole each time.
//  - an act (the strip's document → main, `APP_WINDOW.ACT_CHANNEL`): a press, by name. The page itself sends nothing:
//    it has no preload.
// Words a person sees say Favorites and a star; the wire's `favorite` is Keep renamed (AW-D7 (a)) and calls Keep's own
// door (`artifact.mark`). No URL of the page's, no credential and no path rides the frame.

const Title = z.string().min(1).max(APP_WINDOW.TITLE_CHARS);
const Words = z.string().min(1).max(APP_WINDOW.WORDS_CHARS);

/** The thing a window holds, by the Apps Track's ruling of 2026-12-04 (an app or a page, by its door): an APP is a
 * row of the `artifact.*` doors (by `artifactId`), a PAGE a row of `index.apps.*` (by `appId`). The shape is Publish
 * and Share's `AppTarget`, declared here, unexported, until that union is under this file: then this line imports it,
 * and the wire is unchanged. Read with `ShellOpenAppWindowParams["target"]`. */
const AppTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app"), artifactId: ArtifactId }).passthrough(),
  z.object({ kind: z.literal("page"), appId: MadeAppId }).passthrough(),
]);

/** One app or page, one window: the key main holds its window, its partition and its remembered place by. It is the
 * installer's key for the same thing (`app:<artifactId>`, `page:<appId>`), so an installed app's window keeps the
 * storage and the place its window had before it was installed. */
export function appWindowKey(target: z.infer<typeof AppTarget>): string {
  return target.kind === "app" ? `app:${target.artifactId}` : `page:${target.appId}`;
}

/** `shell.openAppWindow`'s params. `target` is the app or page; `device` the desktop that serves it (the roster's id),
 * which routes and is never shown. `url` is its root HTTPS address as fieldd validated it (AH §6's root rule; the host
 * is that desktop's MagicDNS name). `desktop` is the name its frame says ("Mac mini", "This Mac"); `maker` the agent's
 * label; `day` when it was made (epoch ms); `ink` its project's ink for the fallback icon. `favorite` is present only
 * where Keep's door takes it today (a page: its fold key and whether it is one now; an app's star comes with the mark
 * door's target form, track AP-3). */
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
    favorite: z.object({ foldKey: MadeAppFoldKey, on: z.boolean() }).passthrough().optional(),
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

/** Share, as the card draws it (AW-D1, AW-D4, AW-D5 (a)). Its live states come from Publish and Share's door (PB-2);
 * until that door answers on this Mac, `unready`. `code` is the text the QR encodes; the window draws it. */
export const AppWindowShare = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unready") }).passthrough(),
  z.object({ state: z.literal("off") }).passthrough(),
  z.object({ state: z.literal("opening") }).passthrough(),
  z
    .object({
      state: z.literal("on"),
      link: z.string().min(1).max(2048),
      code: z.string().min(1).max(2048),
    })
    .passthrough(),
  z.object({ state: z.literal("needs-approval") }).passthrough(),
  z.object({ state: z.literal("needs-https") }).passthrough(),
  z.object({ state: z.literal("unavailable"), text: Words.optional() }).passthrough(),
  z.object({ state: z.literal("stopped") }).passthrough(),
]);
export type AppWindowShare = z.infer<typeof AppWindowShare>;

/** Install as App… in ⋯ (IN-D1 (a)); its door is the installer's (IN-3). `unavailable` hides nothing: the row stands,
 * disabled, until the installer answers on this Mac. */
export const APP_WINDOW_INSTALL_STATES = [
  "available",
  "installing",
  "installed",
  "unavailable",
] as const;
export const AppWindowInstall = z.enum(APP_WINDOW_INSTALL_STATES);
export type AppWindowInstall = z.infer<typeof AppWindowInstall>;

/** The band the strip stands on (AW-D3 (a)): the page's own colour, `#rrggbb`, and the ink that reads on it (AW-D8
 * (a)). Absent until the page has painted: the strip stands on the window's own ground. */
export const AppWindowBand = z
  .object({
    color: z.string().regex(/^#[0-9a-f]{6}$/),
    ink: z.enum(["dark", "light"]),
  })
  .passthrough();
export type AppWindowBand = z.infer<typeof AppWindowBand>;

/** The frame, main → the strip, whole each time. `favorite` absent: the app takes no star (a live app). `refused`
 * names the act that just failed, for its one line of words. `ask` stands while a link out waits for the person. */
export const AppWindowFrame = z
  .object({
    title: Title,
    desktop: Words,
    maker: Words.optional(),
    day: z.number().int().nonnegative().optional(),
    ink: z.number().int().nonnegative().optional(),
    iconUrl: z.string().min(1).max(2048).optional(),
    favorite: z.boolean().optional(),
    page: AppWindowPageState,
    band: AppWindowBand.optional(),
    share: AppWindowShare,
    install: AppWindowInstall,
    versions: z.boolean(),
    ask: z
      .object({ host: z.string().min(1).max(253) })
      .passthrough()
      .optional(),
    refused: z.enum(["favorite", "share", "install", "open"]).optional(),
  })
  .passthrough();
export type AppWindowFrame = z.infer<typeof AppWindowFrame>;

/** A press in the strip, by name (the strip's document → main). `overlay` says the card, ⋯'s menu or the ask stands
 * (main grows the strip's view over the page while one does, and shrinks it back). */
export const AppWindowAct = z.discriminatedUnion("act", [
  z.object({ act: z.literal("favorite"), on: z.boolean() }).passthrough(),
  z.object({ act: z.literal("reload") }).passthrough(),
  z.object({ act: z.literal("retry") }).passthrough(),
  z.object({ act: z.literal("versions") }).passthrough(),
  z.object({ act: z.literal("browser") }).passthrough(),
  z.object({ act: z.literal("install") }).passthrough(),
  z.object({ act: z.literal("share") }).passthrough(),
  z.object({ act: z.literal("share-stop") }).passthrough(),
  z.object({ act: z.literal("copy-link") }).passthrough(),
  z.object({ act: z.literal("send") }).passthrough(),
  z.object({ act: z.literal("ask"), open: z.boolean() }).passthrough(),
  z.object({ act: z.literal("overlay"), open: z.boolean() }).passthrough(),
]);
export type AppWindowAct = z.infer<typeof AppWindowAct>;
