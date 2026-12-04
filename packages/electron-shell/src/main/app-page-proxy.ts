import {
  MESH_EGRESS,
  MeshEgressUnavailableDetails,
  PAGE_PROXY,
  SystemShellPageProxyResult,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";

// DS-9 (2026-12-03, AT-D1 (b)) — THE PAGE PROXY ON AN APP'S OWN PARTITION (`thinking-desktop-sync-plane.md` §4 E3,
// DS-D11; contracts `PAGE_PROXY`, `system.shell.pageProxy`). truffle's E3 is a loopback HTTP CONNECT proxy that carries
// a page to a peer's tailnet address as THIS desktop's node, so an app's window loads the app at its real HTTPS origin,
// with its own certificate and cookies, on a Mac with no Tailscale app. Chromium cannot answer a SOCKS5 proxy's
// password (E1), which is why pages ride E3.
//
// This module is main's one rule for it:
//  - fieldd hands the grant (address, username, credential) to the local shell alone; it is read at each `apply`,
//    because a node restart mints new ones;
//  - `apply` sets ONE app partition's proxy: a PAC script that sends the tailnet's names (`PAGE_PROXY.TAILNET_SUFFIX`)
//    to the proxy and everything else DIRECT. It is only ever called with an app's own partition, never the default
//    session and never the product's (app-windows.ts makes every partition it is given);
//  - `answerChallenges` answers the proxy's Basic challenge for THAT proxy only (`isProxy`, its host and its port):
//    any other challenge, a site's own or another proxy's, is cancelled, never answered;
//  - the credential stays in main: no renderer, page, log or agent's environment is handed it (EL7). Nothing here
//    logs it, and the PAC script carries the address alone.
// Honest states, as fieldd's own dials take them (DS-L5): with no node (`mesh-down`), or fieldd out of reach, an app's
// page is NOT loaded and its window says so; a floor that can carry no egress at all (`egress-unsupported`) leaves the
// OS network as the one road, and the partition goes DIRECT (a Mac with the Tailscale app still reaches the app).

/** What `apply` made of one partition. */
export type PageProxyApplied =
  | { state: "proxied"; address: string }
  | { state: "direct" }
  | { state: "unavailable"; reason: "mesh-down" | "fieldd" };

/** The partition's side main touches: its proxy, and its pooled sockets (Electron's own advice after a change). */
export interface PageProxySession {
  setProxy(config: { mode: "pac_script"; pacScript: string } | { mode: "direct" }): Promise<void>;
  closeAllConnections(): Promise<void>;
}

/** Electron's `AuthInfo`, as the `login` event hands it. */
export interface PageProxyAuthInfo {
  isProxy: boolean;
  scheme: string;
  host: string;
  port: number;
  realm: string;
}

export type PageProxyLoginListener = (
  event: { preventDefault(): void },
  details: unknown,
  authInfo: PageProxyAuthInfo,
  callback: (username?: string, password?: string) => void,
) => void;

/** The page's contents: where Chromium asks for a challenge's answer. */
export interface PageProxyContents {
  on(event: "login", listener: PageProxyLoginListener): unknown;
  removeListener(event: "login", listener: PageProxyLoginListener): unknown;
}

export interface PageProxyOptions {
  /** fieldd's `system.shell.pageProxy`, asked as the local shell; it rejects with fieldd's error */
  ask(): Promise<unknown>;
  logger: Logger;
}

/** A host is a tailnet name when it is the suffix or below it, in lower case and without a trailing dot. */
export function isTailnetHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  const suffix = PAGE_PROXY.TAILNET_SUFFIX;
  return name === suffix || name.endsWith(`.${suffix}`);
}

/** The PAC script for one proxy address: the tailnet's names through it, everything else DIRECT. Plain string work
 * only (no PAC helper is called), so the rule is the same one `isTailnetHost` states. The address is a literal
 * loopback `host:port` (`MeshEgressLoopbackAddress`); the script carries no credential. */
export function pagePacScript(address: string): string {
  const suffix = JSON.stringify(PAGE_PROXY.TAILNET_SUFFIX);
  const proxy = JSON.stringify(`PROXY ${address}`);
  return [
    "function FindProxyForURL(url, host) {",
    '  var name = String(host).toLowerCase().replace(/\\.$/, "");',
    `  var suffix = ${suffix};`,
    "  var under = name === suffix ||",
    "    (name.length > suffix.length + 1 &&",
    '      name.slice(name.length - suffix.length - 1) === "." + suffix);',
    `  return under ? ${proxy} : "DIRECT";`,
    "}",
  ].join("\n");
}

/** The PAC script as the URL `Session.setProxy` takes. */
export function pagePacUrl(address: string): string {
  return `data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(pagePacScript(address)).toString("base64")}`;
}

/** `host:port` of a literal loopback address, the brackets of an IPv6 one dropped. */
function splitAddress(address: string): { host: string; port: number } | null {
  const match = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(address);
  if (match === null) return null;
  return { host: (match[1] ?? match[2] ?? "").toLowerCase(), port: Number(match[3]) };
}

/** Whether a challenge is this proxy's own. */
export function isChallengeOf(authInfo: PageProxyAuthInfo, address: string): boolean {
  if (authInfo.isProxy !== true) return false;
  const own = splitAddress(address);
  if (own === null) return false;
  const host = String(authInfo.host)
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return host === own.host && authInfo.port === own.port;
}

type Grant = SystemShellPageProxyResult;

type Asked =
  | { ok: true; grant: Grant }
  | { ok: false; state: "mesh-down" | "unsupported" | "fieldd" };

export class PageProxy {
  /** the last grant fieldd answered; every app partition shares it (one node, one proxy) */
  private grant: Grant | null = null;
  private readonly logger: Logger;

  constructor(private readonly opts: PageProxyOptions) {
    this.logger = opts.logger;
  }

  /** The current grant's address, for a test and the window's diagnostics; never its credential. */
  address(): string | null {
    return this.grant?.address ?? null;
  }

  private async fetchGrant(): Promise<Asked> {
    let raw: unknown;
    try {
      raw = await this.opts.ask();
    } catch (error) {
      // fieldd's client rejects with its error's kind and details (FielddRpcError)
      const details = MeshEgressUnavailableDetails.safeParse(
        (error as { details?: unknown } | null)?.details,
      );
      this.grant = null;
      if (details.success && details.data.state === MESH_EGRESS.STATE_UNSUPPORTED) {
        return { ok: false, state: "unsupported" };
      }
      if (details.success && details.data.state === MESH_EGRESS.STATE_MESH_DOWN) {
        return { ok: false, state: "mesh-down" };
      }
      this.logger.warn(
        "desktop.app_window.page_proxy_unavailable",
        "fieldd did not hand the page proxy; an app's page is not loaded until it does",
        { kind: (error as { kind?: unknown } | null)?.kind ?? "unknown" },
      );
      return { ok: false, state: "fieldd" };
    }
    const parsed = SystemShellPageProxyResult.safeParse(raw);
    if (!parsed.success) {
      this.grant = null;
      this.logger.warn(
        "desktop.app_window.page_proxy_unreadable",
        "fieldd's page proxy answer is outside its contract; an app's page is not loaded",
      );
      return { ok: false, state: "fieldd" };
    }
    this.grant = parsed.data;
    return { ok: true, grant: parsed.data };
  }

  /** Set one app partition's proxy from a fresh grant (module header). */
  async apply(session: PageProxySession): Promise<PageProxyApplied> {
    const asked = await this.fetchGrant();
    if (asked.ok) {
      await session.setProxy({ mode: "pac_script", pacScript: pagePacUrl(asked.grant.address) });
      await session.closeAllConnections();
      return { state: "proxied", address: asked.grant.address };
    }
    if (asked.state === "unsupported") {
      // the floor can carry no egress at all: the OS network is the one road, as fieldd's own dials take it
      await session.setProxy({ mode: "direct" });
      await session.closeAllConnections();
      return { state: "direct" };
    }
    return { state: "unavailable", reason: asked.state === "mesh-down" ? "mesh-down" : "fieldd" };
  }

  /** Answer the proxy's challenge on one page's contents, for this proxy alone (module header). Answers its own stop. */
  answerChallenges(contents: PageProxyContents): () => void {
    /** how many times each credential answered on these contents */
    const answered = new Map<string, number>();
    const answer = (grant: Grant, callback: (username?: string, password?: string) => void) => {
      answered.set(grant.credential, (answered.get(grant.credential) ?? 0) + 1);
      callback(grant.username, grant.credential);
    };
    const listener: PageProxyLoginListener = (event, _details, authInfo, callback) => {
      event.preventDefault();
      const grant = this.grant;
      if (grant === null || !isChallengeOf(authInfo, grant.address)) {
        // a site's own challenge, or another proxy's: never answered
        callback();
        return;
      }
      if ((answered.get(grant.credential) ?? 0) < PAGE_PROXY.CHALLENGE_ANSWERS_MAX) {
        answer(grant, callback);
        return;
      }
      // the proxy keeps refusing this credential: the node restarted and minted another. Ask once more.
      void this.fetchGrant().then(
        (asked) => {
          if (
            asked.ok &&
            asked.grant.credential !== grant.credential &&
            isChallengeOf(authInfo, asked.grant.address)
          ) {
            answer(asked.grant, callback);
            return;
          }
          this.logger.warn(
            "desktop.app_window.page_proxy_refused",
            "the page proxy refused its credential again; the page's request is cancelled",
          );
          callback();
        },
        () => callback(),
      );
    };
    contents.on("login", listener);
    return () => {
      contents.removeListener("login", listener);
    };
  }
}
