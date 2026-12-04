// DS-9 (2026-12-03, AT-D1 (b)) — the page proxy on an app's own partition (main/app-page-proxy.ts). The PAC rule is
// evaluated as Chromium runs it (a script in its own context); the partition's wiring against a fake session; the
// challenge's answer against fake contents; and the whole road against a loopback CONNECT proxy of the test's own that
// demands Basic, as truffle's E3 does: the PAC names it, its 407 is answered by main's listener, the tunnel opens.
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, request } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { PAGE_PROXY, SystemShellPageProxyResult } from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isChallengeOf,
  isTailnetHost,
  PageProxy,
  type PageProxyAuthInfo,
  type PageProxyContents,
  type PageProxyLoginListener,
  pagePacScript,
  pagePacUrl,
} from "../src/main/app-page-proxy";

const FIXTURE = SystemShellPageProxyResult.parse(
  JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "contracts",
        "fixtures",
        "system-shell-page-proxy.valid.json",
      ),
      "utf8",
    ),
  ),
);

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

/** A logger that keeps every line, so a row can say no credential was written. */
function keptLogger(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const keep =
    (level: string) =>
    (...args: unknown[]) =>
      void lines.push(`${level} ${JSON.stringify(args)}`);
  const logger: Logger = {
    child: () => logger,
    trace: keep("trace"),
    debug: keep("debug"),
    info: keep("info"),
    warn: keep("warn"),
    error: keep("error"),
    fatal: keep("fatal"),
    isLevelEnabled: () => true,
  };
  return { logger, lines };
}

function findProxy(script: string, host: string): string {
  return runInNewContext(`${script}\nFindProxyForURL(url, host);`, {
    url: `https://${host}/`,
    host,
  }) as string;
}

function fakeSession() {
  return {
    setProxy: vi.fn(async (_config: unknown) => undefined),
    closeAllConnections: vi.fn(async () => undefined),
  };
}

function fakeContents(): PageProxyContents & { listeners: PageProxyLoginListener[] } {
  const listeners: PageProxyLoginListener[] = [];
  return {
    listeners,
    on: (_event, listener) => listeners.push(listener),
    removeListener: (_event, listener) => {
      const at = listeners.indexOf(listener);
      if (at >= 0) listeners.splice(at, 1);
    },
  };
}

/** One challenge through every listener: what it answered (undefined: still pending), and whether it was taken. */
async function challenge(
  contents: { listeners: PageProxyLoginListener[] },
  authInfo: PageProxyAuthInfo,
): Promise<{ prevented: boolean; answer: [string | undefined, string | undefined] }> {
  let prevented = false;
  const answer = new Promise<[string | undefined, string | undefined]>((resolve) => {
    for (const listener of contents.listeners)
      listener(
        { preventDefault: () => (prevented = true) },
        {},
        authInfo,
        (username?: string, password?: string) => resolve([username, password]),
      );
  });
  return { prevented, answer: await answer };
}

const proxyChallenge = (address: string): PageProxyAuthInfo => {
  const [, host, port] = /^\[?([^\]]+?)\]?:(\d+)$/.exec(address) ?? [];
  return { isProxy: true, scheme: "basic", host: host ?? "", port: Number(port), realm: "tailnet" };
};

describe("DS-9 — the PAC rule: the tailnet's names through the proxy, everything else direct", () => {
  const rows: Array<[string, boolean]> = [
    ["mac-mini.tail1234.ts.net", true],
    ["MAC-MINI.Tail1234.TS.NET", true],
    ["mac-mini.tail1234.ts.net.", true],
    [PAGE_PROXY.TAILNET_SUFFIX, true],
    ["example.com", false],
    ["evil-ts.net", false],
    ["ts.net.example.com", false],
    ["127.0.0.1", false],
    ["localhost", false],
  ];
  it.each(rows)("%s → proxied %s, as Chromium would run the script", (host, proxied) => {
    const script = pagePacScript(FIXTURE.address);
    expect(findProxy(script, host)).toBe(proxied ? `PROXY ${FIXTURE.address}` : "DIRECT");
    expect(isTailnetHost(host)).toBe(proxied);
  });

  it("is handed to the session as a data URL holding the address and no credential", () => {
    const url = pagePacUrl(FIXTURE.address);
    expect(url.startsWith("data:application/x-ns-proxy-autoconfig;base64,")).toBe(true);
    const script = Buffer.from(url.slice(url.indexOf(",") + 1), "base64").toString("utf8");
    expect(script).toBe(pagePacScript(FIXTURE.address));
    expect(script).toContain(FIXTURE.address);
    expect(script).not.toContain(FIXTURE.credential);
  });

  it("carries an IPv6 loopback address as the floor answers it", () => {
    expect(findProxy(pagePacScript("[::1]:41642"), "a.b.ts.net")).toBe("PROXY [::1]:41642");
  });
});

describe("DS-9 — one app partition's wiring", () => {
  it("sets the PAC from a fresh grant and drops the pooled sockets", async () => {
    const session = fakeSession();
    const ask = vi.fn(async () => ({ ...FIXTURE }));
    const proxy = new PageProxy({ ask, logger: keptLogger().logger });
    await expect(proxy.apply(session)).resolves.toEqual({
      state: "proxied",
      address: FIXTURE.address,
    });
    expect(session.setProxy).toHaveBeenCalledWith({
      mode: "pac_script",
      pacScript: pagePacUrl(FIXTURE.address),
    });
    expect(session.closeAllConnections).toHaveBeenCalledTimes(1);
    // read at each apply: a node restart's new port reaches the next partition
    ask.mockResolvedValueOnce({ ...FIXTURE, address: "127.0.0.1:41700" });
    await expect(proxy.apply(session)).resolves.toEqual({
      state: "proxied",
      address: "127.0.0.1:41700",
    });
  });

  it("goes direct only where the floor can carry no egress at all", async () => {
    const session = fakeSession();
    const proxy = new PageProxy({
      ask: async () => {
        throw Object.assign(new Error("no egress"), {
          kind: "UNAVAILABLE",
          details: { service: "mesh", state: "egress-unsupported" },
        });
      },
      logger: keptLogger().logger,
    });
    await expect(proxy.apply(session)).resolves.toEqual({ state: "direct" });
    expect(session.setProxy).toHaveBeenCalledWith({ mode: "direct" });
  });

  it("loads nothing with no node, with fieldd out of reach, or with an answer it cannot read", async () => {
    const refusals: Array<[() => Promise<unknown>, string]> = [
      [
        async () => {
          throw Object.assign(new Error("down"), {
            kind: "UNAVAILABLE",
            details: { service: "mesh", state: "mesh-down", gatewayState: "disabled" },
          });
        },
        "mesh-down",
      ],
      [
        async () => {
          throw Object.assign(new Error("gone"), { kind: "UNAVAILABLE" });
        },
        "fieldd",
      ],
      [async () => ({ address: "example.com:80", username: "tsnet", credential: "c" }), "fieldd"],
    ];
    for (const [ask, reason] of refusals) {
      const session = fakeSession();
      const proxy = new PageProxy({ ask, logger: keptLogger().logger });
      await expect(proxy.apply(session)).resolves.toEqual({ state: "unavailable", reason });
      expect(session.setProxy).not.toHaveBeenCalled();
      expect(proxy.address()).toBeNull();
    }
  });
});

describe("DS-9 — the challenge is answered for this proxy alone", () => {
  it("answers the proxy's own challenge, and cancels a site's and another proxy's", async () => {
    const { logger, lines } = keptLogger();
    const proxy = new PageProxy({ ask: async () => ({ ...FIXTURE }), logger });
    await proxy.apply(fakeSession());
    const contents = fakeContents();
    const stop = proxy.answerChallenges(contents);

    const own = await challenge(contents, proxyChallenge(FIXTURE.address));
    expect(own).toEqual({ prevented: true, answer: [FIXTURE.username, FIXTURE.credential] });

    const site = await challenge(contents, {
      ...proxyChallenge(FIXTURE.address),
      isProxy: false,
    });
    expect(site).toEqual({ prevented: true, answer: [undefined, undefined] });

    const otherPort = await challenge(contents, {
      ...proxyChallenge(FIXTURE.address),
      port: proxyChallenge(FIXTURE.address).port + 1,
    });
    expect(otherPort.answer).toEqual([undefined, undefined]);

    const otherHost = await challenge(contents, {
      ...proxyChallenge(FIXTURE.address),
      host: "10.0.0.1",
    });
    expect(otherHost.answer).toEqual([undefined, undefined]);

    stop();
    expect(contents.listeners).toHaveLength(0);
    expect(lines.join("\n")).not.toContain(FIXTURE.credential);
  });

  it("matches an IPv6 proxy whichever way Chromium spells its host", () => {
    const info = proxyChallenge("[::1]:41642");
    expect(isChallengeOf(info, "[::1]:41642")).toBe(true);
    expect(isChallengeOf({ ...info, host: "[::1]" }, "[::1]:41642")).toBe(true);
    expect(isChallengeOf({ ...info, isProxy: false }, "[::1]:41642")).toBe(false);
  });

  it("answers no challenge before a grant, and cancels them", async () => {
    const proxy = new PageProxy({ ask: async () => ({ ...FIXTURE }), logger: keptLogger().logger });
    const contents = fakeContents();
    proxy.answerChallenges(contents);
    const early = await challenge(contents, proxyChallenge(FIXTURE.address));
    expect(early.answer).toEqual([undefined, undefined]);
  });

  it("asks fieldd again once a credential is refused past the bound, and cancels when it has not moved", async () => {
    const { logger, lines } = keptLogger();
    const ask = vi.fn(async () => ({ ...FIXTURE }));
    const proxy = new PageProxy({ ask, logger });
    await proxy.apply(fakeSession());
    const contents = fakeContents();
    proxy.answerChallenges(contents);
    for (let i = 0; i < PAGE_PROXY.CHALLENGE_ANSWERS_MAX; i++) {
      const answered = await challenge(contents, proxyChallenge(FIXTURE.address));
      expect(answered.answer).toEqual([FIXTURE.username, FIXTURE.credential]);
    }
    expect(ask).toHaveBeenCalledTimes(1);

    // the node restarted on the same port and minted another credential: the fresh one answers
    ask.mockResolvedValueOnce({ ...FIXTURE, credential: "minted-again" });
    const fresh = await challenge(contents, proxyChallenge(FIXTURE.address));
    expect(fresh.answer).toEqual([FIXTURE.username, "minted-again"]);
    expect(ask).toHaveBeenCalledTimes(2);

    // refused past the bound again, and fieldd says the same credential: cancelled
    await challenge(contents, proxyChallenge(FIXTURE.address));
    ask.mockResolvedValueOnce({ ...FIXTURE, credential: "minted-again" });
    const stale = await challenge(contents, proxyChallenge(FIXTURE.address));
    expect(stale.answer).toEqual([undefined, undefined]);
    expect(lines.join("\n")).not.toContain("minted-again");
    expect(lines.join("\n")).not.toContain(FIXTURE.credential);
  });
});

describe("DS-9 — the road, against a loopback CONNECT proxy that demands Basic as E3 does", () => {
  it("names the proxy for a tailnet page, answers its 407 with the grant, and the tunnel opens", async () => {
    const credential = "credential-of-the-test-proxy";
    const seen: Array<{ target: string | undefined; auth: string | undefined }> = [];
    const server = createServer();
    server.on("connect", (req: IncomingMessage, socket: Socket) => {
      const auth = req.headers["proxy-authorization"];
      seen.push({ target: req.url, auth });
      const expected = `Basic ${Buffer.from(`tsnet:${credential}`).toString("base64")}`;
      if (auth !== expected) {
        socket.end(
          'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="tailnet"\r\nContent-Length: 0\r\n\r\n',
        );
        return;
      }
      socket.end("HTTP/1.1 200 Connection Established\r\n\r\n");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const address = `127.0.0.1:${(server.address() as AddressInfo).port}`;

    const proxy = new PageProxy({
      ask: async () => ({ address, username: "tsnet", credential }),
      logger: keptLogger().logger,
    });
    const session = fakeSession();
    await proxy.apply(session);
    const pac = session.setProxy.mock.calls[0]?.[0] as { pacScript: string };
    const script = Buffer.from(
      pac.pacScript.slice(pac.pacScript.indexOf(",") + 1),
      "base64",
    ).toString("utf8");
    const page = "mac-mini.tail1234.ts.net";
    const decision = findProxy(script, page);
    expect(decision).toBe(`PROXY ${address}`);
    expect(findProxy(script, "example.com")).toBe("DIRECT");

    const contents = fakeContents();
    proxy.answerChallenges(contents);
    const [proxyHost, proxyPort] = decision.slice("PROXY ".length).split(":");
    const connect = (authorization?: string) =>
      new Promise<number>((resolve, reject) => {
        const req = request({
          host: proxyHost,
          port: Number(proxyPort),
          method: "CONNECT",
          path: `${page}:443`,
          headers: authorization === undefined ? {} : { "proxy-authorization": authorization },
        });
        req.on("connect", (res: IncomingMessage, socket: Socket) => {
          socket.destroy();
          resolve(res.statusCode ?? 0);
        });
        req.on("response", (res: IncomingMessage) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on("error", reject);
        req.end();
      });

    // Chromium's first CONNECT carries nothing; the 407 becomes a `login` with the proxy's host and port
    expect(await connect()).toBe(407);
    const asked = await challenge(contents, {
      isProxy: true,
      scheme: "basic",
      host: proxyHost ?? "",
      port: Number(proxyPort),
      realm: "tailnet",
    });
    const [username, password] = asked.answer;
    expect(
      await connect(`Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`),
    ).toBe(200);
    expect(seen.map((row) => row.target)).toEqual([`${page}:443`, `${page}:443`]);
  });
});
