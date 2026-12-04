import type { AppWindowFrame, AppWindowShare } from "@vibefield/contracts";

// IN-2 (2026-12-03) — the app's window's words (DESIGN.md §9 "The app's window"). One place, so the strip, its card,
// its menu and its faces say the same thing the catalog shows. Favorites is Keep renamed (AW-D7 (a)): no word here
// says Keep.

/** The star's name for itself, said aloud and on its tooltip. */
export function starWords(on: boolean): string {
  return on ? "Remove from Favorites" : "Add to Favorites";
}

/** The card's second line: who made it, and on which desktop it runs. */
export function madeByWords(frame: Pick<AppWindowFrame, "maker" | "desktop">): string {
  return frame.maker === undefined
    ? `On ${frame.desktop}`
    : `Made by ${frame.maker} · ${frame.desktop}`;
}

/** The card's foot: the day it was made, as the Mac writes a date. */
export function dayWords(day: number | undefined): string | undefined {
  if (day === undefined) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(day));
}

/** The face over the page while it is not shown: its heading and its line. */
export function faceWords(frame: Pick<AppWindowFrame, "page" | "desktop">): {
  title: string;
  line?: string;
  retry: boolean;
} {
  switch (frame.page) {
    case "opening":
      return { title: `Opening on ${frame.desktop}…`, retry: false };
    case "unreachable":
      return { title: `Can’t reach ${frame.desktop}`, line: "It isn’t answering.", retry: true };
    case "offline":
      return {
        title: `Can’t reach ${frame.desktop}`,
        line: "This Mac isn’t connected to your devices right now.",
        retry: true,
      };
    default:
      return { title: "", retry: false };
  }
}

/** Share's words on the card, by its state. */
export function shareWords(
  share: AppWindowShare,
  desktop: string,
): { need?: { head: string; line: string }; line?: string; wait?: string; go?: string } {
  switch (share.state) {
    case "unready":
      return {
        go: "Share",
        line: "Sharing isn’t on this Mac yet. It comes with Publish and Share.",
      };
    case "off":
      return { go: "Share", line: "Anyone with the link can open it, from any phone or computer." };
    case "opening":
      return { wait: "Making its link…" };
    case "needs-approval":
      return {
        need: {
          head: `Once for ${desktop}`,
          line: "Public links need one setting turned on for your tailnet, in Tailscale.",
        },
        go: "Turn on in Tailscale",
        line: "The card carries on by itself once it’s on.",
      };
    case "needs-https":
      return {
        need: {
          head: `Once for ${desktop}`,
          line: "Public links need HTTPS, which your tailnet turns on in Tailscale.",
        },
        go: "Turn on HTTPS in Tailscale",
      };
    case "unavailable":
      return {
        need: {
          head: `Public links can’t be made on ${desktop} right now`,
          line: share.text ?? "Tailscale didn’t say why.",
        },
      };
    case "stopped":
      return {
        need: { head: "Stopped", line: "The old link and its QR code no longer open it." },
        go: "Share",
        line: "Anyone with the link can open it, from any phone or computer.",
      };
    case "on":
      return { line: `Opens while ${desktop} is awake.` };
  }
}

/** ⋯'s rows. */
export const MENU_WORDS = {
  reload: "Reload",
  versions: "Versions…",
  browser: "Open in Browser",
  install: "Install as App…",
  installing: "Installing…",
  installed: "Installed",
} as const;

/** The link-out ask. */
export function askWords(host: string, title: string): { head: string; line: string } {
  return {
    head: `Open ${host} in your browser?`,
    line: `${title} is opening a page outside VibeField.`,
  };
}

/** One line for an act that did not go through. */
export function refusedWords(
  frame: Pick<AppWindowFrame, "refused" | "title" | "favorite">,
): string | undefined {
  switch (frame.refused) {
    case "favorite":
      return frame.favorite === true
        ? `Couldn’t remove ${frame.title} from Favorites.`
        : `Couldn’t add ${frame.title} to Favorites.`;
    case "share":
      return `Couldn’t share ${frame.title}.`;
    case "install":
      return `Couldn’t install ${frame.title}.`;
    case "open":
      return "Couldn’t open it in your browser.";
    default:
      return undefined;
  }
}
