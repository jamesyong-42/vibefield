// AP-2 (2026-12-03; AP-D3 (a) of Apps and Pages, "apart from its neighbours"; AP-D2 (a), the picture and its glyph;
// the lead's ruling 1, 2026-12-04) — the dealt icons on one desktop: the dealer (`dealt-icons/dealer.ts`, the design
// page's own arithmetic), the deals kept in the settings document (`dealtIcons`, one register per target), and the
// service that deals this desktop's APPS at once and a PAGE only when asked, and has each app's picture drawn by the
// shell and linked into the app's own preview folder. Unit rows over a real SettingsDocService on a temp data dir; the
// shell is a stand-in that writes the files main would, and each app's preview folder is made as its artifact service
// makes it. *Amended 2026-12-04 (the person's ruling of that day; AP-7a):* apps alone. A page is refused and never
// dealt, an app is dealt at its publish (`dealApp`), and its glyph is its own publish's word (`iconWordOf`).
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AppTarget,
  appTargetKey,
  DEALT_ICON,
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  type DealtIconFace,
  dealtIconVariant,
  LAYOUT,
  MADE_APP_LIMITS,
  SETTINGS_DOC_SECTIONS,
  type ShellIconsDrawParams,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { dealOne, deckReads, hashStr, type Placed, placedOf, rng } from "../src/dealt-icons/dealer";
import { DECK } from "../src/dealt-icons/deck.generated";
import {
  type AppDealTarget,
  type DealSubject,
  DealtIconRefusal,
  DealtIconService,
  dealtIconKey,
} from "../src/dealt-icons/service";
import { SettingsDocService } from "../src/settings-doc";

const HERE = dirname(fileURLToPath(import.meta.url));

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

function tempDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vf-dealt-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function settingsOn(dataDir: string): SettingsDocService {
  const svc = new SettingsDocService({ dataDir });
  cleanup.push(() => svc.dispose());
  return svc;
}

const artifactId = (n: number): string => `01J${String(n).padStart(23, "0")}`;
const appTarget = (n: number): AppDealTarget => ({ kind: "app", artifactId: artifactId(n) });
/** A page, which is never dealt (AP-7a): named only to be refused. */
const pageTarget = (n: number): AppTarget => ({
  kind: "page",
  appId: n.toString(16).padStart(64, "a"),
});

/** An app this desktop holds. */
const app = (n: number, opts: Partial<DealSubject> = {}): DealSubject => ({
  target: appTarget(n),
  project: undefined,
  at: 1_000 + n,
  ...opts,
});
/** The preview folder the artifact service makes for each app it serves. */
function previewFolders(dataDir: string, apps: readonly DealSubject[]): void {
  for (const one of apps) {
    if (one.target.kind !== "app") continue;
    mkdirSync(join(dataDir, ...LAYOUT.ARTIFACT_PREVIEWS_DIR, one.target.artifactId), {
      recursive: true,
    });
  }
}

/** Where an app's served picture is linked. */
const servedDir = (dataDir: string, id: string, face: DealtIconFace): string =>
  join(
    dataDir,
    ...LAYOUT.ARTIFACT_PREVIEWS_DIR,
    id,
    DEALT_ICON.DIR,
    `v${DEALT_ICON.ENGINE}`,
    dealtIconVariant(face),
  );
const drawnDir = (dataDir: string, face: DealtIconFace): string =>
  join(
    dataDir,
    ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR,
    `v${DEALT_ICON.ENGINE}`,
    dealtIconVariant(face),
  );

/** The shell's stand-in: writes every served size of the asked face where main would, and remembers the asks. */
function shell(dataDir: string, opts: { fail?: (face: DealtIconFace) => boolean } = {}) {
  const asked: ShellIconsDrawParams[] = [];
  let available = true;
  return {
    asked,
    setAvailable: (on: boolean) => {
      available = on;
    },
    available: () => available,
    draw: async (params: ShellIconsDrawParams) => {
      asked.push(params);
      if (opts.fail?.(params.face) === true) throw new Error("no WebGPU in the drawing window");
      const dir = drawnDir(dataDir, params.face);
      mkdirSync(dir, { recursive: true });
      for (const px of DEALT_ICON.SIZES) writeFileSync(join(dir, `${px}.png`), `png ${px}`);
      return { drawn: true as const, files: DEALT_ICON.SIZES.length, engine: DEALT_ICON.ENGINE };
    },
  };
}

async function serviceOn(
  settings: SettingsDocService,
  dataDir: string,
  apps: () => readonly DealSubject[],
  stand: ReturnType<typeof shell>,
  extra: {
    others?: () => readonly DealSubject[];
    iconWordOf?: (artifactId: string) => string | undefined;
    now?: () => number;
    retryMs?: number;
  } = {},
) {
  const service = await DealtIconService.open({
    settings,
    dataDir,
    device: () => "dev-a",
    apps,
    draw: stand.draw,
    drawAvailable: stand.available,
    ...extra,
  });
  cleanup.push(() => service.dispose());
  return service;
}

/** Every draw the service has queued, settled. */
async function settled(service: DealtIconService): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await service.settle();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

describe("the vendored deck (tooling/dealt-icons/vendor.mjs)", () => {
  it("is its source's table and nothing else: its body hashes to its header, and its pin is the tool's", () => {
    const text = readFileSync(join(HERE, "..", "src", "dealt-icons", "deck.generated.ts"), "utf8");
    const cut = text.indexOf("\n\n");
    const header = text.slice(0, cut).split("\n");
    const body = text.slice(cut + 2);
    expect(header[0]).toMatch(/^\/\/ GENERATED by tooling\/dealt-icons\/vendor\.mjs/u);
    const pin = header[1]?.match(/^\/\/ sha256 ([0-9a-f]{64}) src\/deck\.js$/u)?.[1];
    expect(pin).toBeDefined();
    const tool = readFileSync(
      join(HERE, "..", "..", "..", "tooling", "dealt-icons", "vendor.mjs"),
      "utf8",
    );
    expect(tool).toContain(`sha256: "${pin}"`);
    const own = header[2]?.match(/^\/\/ body sha256 ([0-9a-f]{64})$/u)?.[1];
    expect(createHash("sha256").update(body).digest("hex")).toBe(own);
  });
});

describe("the dealer — the design page's own arithmetic", () => {
  it("reads the deck's baked table in the contracts' order", () => {
    expect(deckReads()).toBe(true);
    expect(DECK.d).toHaveLength(DEALT_ICON_PATTERNS.length * DEALT_ICON_PALETTES.length);
    expect(DECK.d.every((row) => row.length === 28)).toBe(true);
  });

  it("keeps the page's seeded stream: FNV-1a and Park–Miller, bit for bit", () => {
    expect(hashStr("")).toBe(2166136261);
    expect(hashStr("a")).toBe(0xe40c292c);
    const r = rng(1);
    expect(r()).toBeCloseTo(16806 / 2147483646, 15);
  });

  it("deals 40 apps exactly as the page dealt them, one at a time", () => {
    const golden = JSON.parse(
      readFileSync(join(HERE, "fixtures", "dealt-icons", "deal.golden.json"), "utf8"),
    ) as { apps: { key: string; project: string | null; pattern: string; palette: string }[] };
    const placed: Placed[] = [];
    for (const app of golden.apps) {
      const project = app.project ?? undefined;
      const dealt = dealOne({ key: app.key, project }, placed);
      expect(dealt, app.key).toEqual({ pattern: app.pattern, palette: app.palette });
      const one = placedOf(dealt, project);
      if (one !== undefined) placed.push(one);
    }
  });

  it("no palette comes round again until all 28 are out, nor a pattern until all seven", () => {
    const placed: Placed[] = [];
    for (let n = 0; n < 56; n += 1) {
      const dealt = dealOne({ key: `k${n}`, project: `p${n % 3}` }, placed);
      const one = placedOf(dealt, `p${n % 3}`);
      if (one === undefined) throw new Error("dealt a word the deck does not hold");
      placed.push(one);
      const pals = placed.map((p) => p.pal);
      const round = Math.floor((placed.length - 1) / 28);
      expect(pals.slice(round * 28)).toEqual([...new Set(pals.slice(round * 28))]);
      const pats = placed.map((p) => p.pat);
      const patRound = Math.floor((placed.length - 1) / 7);
      expect(pats.slice(patRound * 7)).toEqual([...new Set(pats.slice(patRound * 7))]);
    }
  });
});

describe("the deals in the settings document", () => {
  it("are written once per thing and never replaced; a value it cannot read is no deal", async () => {
    const settings = settingsOn(tempDataDir());
    const key = dealtIconKey(appTarget(1));
    expect(key).toBe(
      createHash("sha256")
        .update(appTargetKey(appTarget(1)))
        .digest("hex"),
    );
    const first = await settings.setDealt(
      [{ key, deal: { pattern: "print", palette: "oxblood", at: 1 } }],
      "test",
    );
    expect(first).toEqual({ written: 1, unchanged: 0, full: 0 });
    const again = await settings.setDealt(
      [{ key, deal: { pattern: "night", palette: "prism", at: 2 } }],
      "test",
    );
    expect(again).toEqual({ written: 0, unchanged: 1, full: 0 });
    expect(settings.dealtIconsNow().get(key)).toEqual({
      pattern: "print",
      palette: "oxblood",
      at: 1,
    });
    const map = settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.DEALT_ICONS);
    map.set("f".repeat(64), { pattern: "rings", palette: "prism", at: 3 });
    map.set("not-a-digest", { pattern: "night", palette: "prism", at: 3 });
    settings.hostDoc().commit();
    expect([...settings.dealtIconsNow().keys()]).toEqual([key]);
    const stored = JSON.stringify(settings.hostDoc().toJSON());
    expect(stored, "never the target itself").not.toContain(appTargetKey(appTarget(1)));
  });

  it("an app and a page never share a key (so a page's key an older build wrote never answers an app)", () => {
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(dealtIconKey({ kind: "app", artifactId: id })).not.toBe(
      dealtIconKey({ kind: "page", appId: "a".repeat(64) }),
    );
  });

  it("past MADE_APP_LIMITS.INTENTS nothing more is written", async () => {
    const settings = settingsOn(tempDataDir());
    const map = settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.DEALT_ICONS);
    for (let n = 0; n < MADE_APP_LIMITS.INTENTS; n += 1) {
      map.set(n.toString(16).padStart(64, "0"), { pattern: "print", palette: "pearl", at: n });
    }
    settings.hostDoc().commit();
    const result = await settings.setDealt(
      [{ key: dealtIconKey(appTarget(1)), deal: { pattern: "night", palette: "prism", at: 1 } }],
      "test",
    );
    expect(result).toEqual({ written: 0, unchanged: 0, full: 1 });
  });

  it("two desktops dealing one thing at once end on ONE deal, the same on both", async () => {
    const a = settingsOn(tempDataDir());
    const b = settingsOn(tempDataDir());
    const key = dealtIconKey(appTarget(5));
    await a.setDealt([{ key, deal: { pattern: "print", palette: "oxblood", at: 1 } }], "a");
    await b.setDealt([{ key, deal: { pattern: "warp", palette: "comet", at: 1 } }], "b");
    const fromA = a.hostDoc().export({ mode: "update" });
    const fromB = b.hostDoc().export({ mode: "update" });
    a.hostDoc().import(fromB);
    b.hostDoc().import(fromA);
    const onA = a.dealtIconsNow().get(key);
    expect(onA).toBeDefined();
    expect(b.dealtIconsNow().get(key)).toEqual(onA);
  });
});

describe("the service — apps alone, each at its publish", () => {
  it("deals the apps this desktop holds, oldest first, as the dealer would, and never another's app", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    stand.setAvailable(false);
    const apps = [app(3), app(1), app(2)];
    const others = [app(9)];
    const service = await serviceOn(settings, dataDir, () => apps, stand, {
      others: () => others,
    });
    await service.settle();
    const deals = settings.dealtIconsNow();
    expect(deals.size).toBe(3);
    expect(service.of(pageTarget(1)), "a page is never dealt").toBeUndefined();
    expect(
      service.of(appTarget(9)),
      "another desktop's app is its origin's to deal",
    ).toBeUndefined();
    // the dealer over the same apps in the same order (1, 2, 3)
    const placed: Placed[] = [];
    for (const one of [app(1), app(2), app(3)]) {
      const dealt = dealOne({ key: appTargetKey(one.target), project: undefined }, placed);
      expect(service.of(one.target), appTargetKey(one.target)).toEqual(dealt);
      const placedOne = placedOf(dealt, undefined);
      if (placedOne !== undefined) placed.push(placedOne);
    }
    expect(stand.asked, "no shell: nothing drawn").toEqual([]);
  });

  it("draws each app's picture once, links its served sizes into the app's preview folder, then names this desktop", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    const apps = [app(1), app(2)];
    previewFolders(dataDir, apps);
    const service = await serviceOn(settings, dataDir, () => apps, stand);
    const heard: string[] = [];
    service.onChanged(() => heard.push("changed"));
    await settled(service);
    expect(stand.asked).toHaveLength(2);
    for (const one of apps) {
      const icon = service.of(one.target);
      expect(icon?.servedBy).toBe("dev-a");
      const id = (one.target as { artifactId: string }).artifactId;
      for (const px of DEALT_ICON.SIZES) {
        expect(
          statSync(join(servedDir(dataDir, id, icon as DealtIconFace), `${px}.png`)).ino,
          "a hard link, never a copy",
        ).toBe(statSync(join(drawnDir(dataDir, icon as DealtIconFace), `${px}.png`)).ino);
      }
    }
    expect(heard.length).toBeGreaterThanOrEqual(3); // the deals, then each picture

    // the next boot over the same folders: what is linked is served without a draw
    const fresh = shell(dataDir);
    const again = await serviceOn(settings, dataDir, () => apps, fresh);
    await settled(again);
    expect(again.of(app(1).target)?.servedBy).toBe("dev-a");
    expect(fresh.asked).toEqual([]);
  });

  it("links a picture main already drew without a draw, and waits for an app's preview folder before linking", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    const face = { pattern: "night", palette: "neptune" } as const;
    await settings.setDealt(
      [
        { key: dealtIconKey(appTarget(1)), deal: { ...face, at: 1 } },
        { key: dealtIconKey(appTarget(2)), deal: { ...face, at: 2 } },
      ],
      "test",
    );
    await stand.draw({ face, set: "served" });
    stand.asked.length = 0;
    const apps = [app(1), app(2)];
    previewFolders(dataDir, [app(1)]);
    const service = await serviceOn(settings, dataDir, () => apps, stand);
    await settled(service);
    expect(stand.asked).toEqual([]);
    expect(service.of(appTarget(1))?.servedBy).toBe("dev-a");
    expect(
      service.of(appTarget(2))?.servedBy,
      "no preview folder yet: nowhere to link",
    ).toBeUndefined();
    expect(existsSync(join(dataDir, ...LAYOUT.ARTIFACT_PREVIEWS_DIR, artifactId(2)))).toBe(false);
    previewFolders(dataDir, [app(2)]);
    service.reconsider();
    await settled(service);
    expect(service.of(appTarget(2))?.servedBy).toBe("dev-a");
  });

  it("a failed drawing leaves today's icon, and no drawing is asked again until the retry, or a shell registers", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    let failing = true;
    const stand = shell(dataDir, { fail: () => failing });
    let now = 10_000;
    const apps = [app(1), app(2)];
    previewFolders(dataDir, apps);
    const service = await serviceOn(settings, dataDir, () => apps, stand, {
      now: () => now,
      retryMs: 60_000,
    });
    await settled(service);
    expect(stand.asked, "one failure holds every drawing").toHaveLength(1);
    expect(service.of(app(1).target)?.servedBy).toBeUndefined();
    await settled(service);
    expect(stand.asked, "not asked again inside the retry").toHaveLength(1);
    failing = false;
    now += 60_000;
    await settled(service);
    expect(stand.asked).toHaveLength(3);
    expect(service.of(app(1).target)?.servedBy).toBe("dev-a");
    expect(service.of(app(2).target)?.servedBy).toBe("dev-a");

    // a shell that registers lifts the wait at once
    const otherDir = tempDataDir();
    const other = settingsOn(otherDir);
    let broken = true;
    const second = shell(otherDir, { fail: () => broken });
    previewFolders(otherDir, [app(3)]);
    const again = await serviceOn(other, otherDir, () => [app(3)], second, {
      now: () => now,
      retryMs: 60_000,
    });
    await settled(again);
    expect(second.asked).toHaveLength(1);
    broken = false;
    again.shellRegistered();
    await settled(again);
    expect(second.asked).toHaveLength(2);
    expect(again.of(app(3).target)?.servedBy).toBe("dev-a");
  });

  // AP-7a (2026-12-04) — an app's glyph is the icon word its own publish gave (`iconWordOf`, the port PB-8 fills),
  // through AP-2's rule: a §13 name is the glyph, any other word the picture alone
  it("an app whose publish named a §13 word wears its glyph, drawn as a picture of its own; any other word is the picture alone", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    const apps = [app(1), app(2), app(3), app(4)];
    previewFolders(dataDir, apps);
    const words = new Map<string, string>([
      [artifactId(1), "globe"],
      [artifactId(2), "chart"],
      [artifactId(3), "Type Text"],
    ]);
    const service = await serviceOn(settings, dataDir, () => apps, stand, {
      iconWordOf: (id) => words.get(id),
    });
    await settled(service);
    expect(service.of(app(1).target)?.glyph).toBe("globe");
    expect(service.of(app(2).target)?.glyph, "a word §13 does not hold names none").toBeUndefined();
    expect(service.of(app(3).target)?.glyph, "a space is the name's hyphen").toBe("type-text");
    expect(service.of(app(4).target)?.glyph, "no word, no glyph").toBeUndefined();
    // (sorted as strings: "null" between the two names)
    expect(stand.asked.map((ask) => ask.face.glyph ?? null).sort()).toEqual([
      "globe",
      null,
      null,
      "type-text",
    ]);
    // read at every answer, never kept in the deal: a word that moves moves the glyph and draws the picture again
    const before = service.of(app(2).target) as DealtIconFace;
    words.set(artifactId(2), "folder");
    const after = await service.dealApp(artifactId(2));
    expect(after).toMatchObject({
      pattern: before.pattern,
      palette: before.palette,
      glyph: "folder",
    });
    await settled(service);
    expect(service.of(app(2).target)?.servedBy, "the new picture is drawn and linked").toBe(
      "dev-a",
    );
    expect(stand.asked.at(-1)?.face.glyph).toBe("folder");
  });

  it("hears a deal merged from another desktop for an app it holds, and draws it here", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const other = settingsOn(tempDataDir());
    const stand = shell(dataDir);
    stand.setAvailable(false);
    const mine = app(7);
    previewFolders(dataDir, [mine]);
    await other.setDealt(
      [{ key: dealtIconKey(mine.target), deal: { pattern: "night", palette: "neptune", at: 5 } }],
      "other",
    );
    settings.hostDoc().import(other.hostDoc().export({ mode: "update" }));
    settings.hostOwner().merged?.();
    const service = await serviceOn(settings, dataDir, () => [mine], stand);
    await settled(service);
    expect(service.of(mine.target)).toEqual({ pattern: "night", palette: "neptune" });
    stand.setAvailable(true);
    service.shellRegistered();
    await settled(service);
    expect(service.of(mine.target)).toEqual({
      pattern: "night",
      palette: "neptune",
      servedBy: "dev-a",
    });
  });

  // AP-7a (2026-12-04; the person's ruling of that day: the app gets its icon during its publish) — the one function a
  // publish calls
  it("dealApp deals the app at its publish and answers its face; again it keeps the deal and writes nothing", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    stand.setAvailable(false);
    const apps: DealSubject[] = [app(1)];
    const service = await serviceOn(settings, dataDir, () => apps, stand);
    await settled(service);
    // a publish: the artifact service holds the new app, then the publish asks for its face
    apps.push(app(2));
    const heard: string[] = [];
    service.onChanged(() => heard.push("changed"));
    const face = await service.dealApp(artifactId(2));
    const placed = [placedOf(service.of(appTarget(1)) as DealtIconFace, undefined)].flatMap(
      (one) => (one === undefined ? [] : [one]),
    );
    expect(face).toEqual(dealOne({ key: appTargetKey(appTarget(2)), project: undefined }, placed));
    expect(face.servedBy, "not drawn yet: no shell").toBeUndefined();
    expect(heard.length, "the doors are told").toBeGreaterThan(0);
    const written = settings.dealtIconsNow().size;
    expect(await service.dealApp(artifactId(2)), "a dealt app keeps its deal").toEqual(face);
    expect(settings.dealtIconsNow().size).toBe(written);
    // before the artifact service holds it, a publish's ask is refused, and nothing is written
    const early = await service.dealApp(artifactId(5)).catch((error: unknown) => error);
    expect(early).toBeInstanceOf(DealtIconRefusal);
    expect((early as DealtIconRefusal).reason).toBe("unknown");
    expect(settings.dealtIconsNow().size).toBe(written);
  });

  it("refuses a page in its own word, reading and writing nothing; a page's key an older build wrote answers nothing and stays", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    stand.setAvailable(false);
    // an older build dealt a page at its install: its key stands in the document
    const oldPageKey = dealtIconKey(pageTarget(1));
    await settings.setDealt(
      [{ key: oldPageKey, deal: { pattern: "night", palette: "prism", at: 1 } }],
      "older",
    );
    const service = await serviceOn(settings, dataDir, () => [app(1)], stand);
    await settled(service);
    const refused = await service.dealNow(pageTarget(1)).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(DealtIconRefusal);
    expect((refused as DealtIconRefusal).reason).toBe("page");
    const unnamed = await service.dealNow(pageTarget(2)).catch((error: unknown) => error);
    expect((unnamed as DealtIconRefusal).reason, "any page, named or not").toBe("page");
    expect(service.of(pageTarget(1)), "the old page key answers no door").toBeUndefined();
    expect(settings.dealtIconsNow().get(oldPageKey), "and nothing removes it").toEqual({
      pattern: "night",
      palette: "prism",
      at: 1,
    });
    expect(settings.dealtIconsNow().size, "the app's deal beside it, and nothing for a page").toBe(
      2,
    );
  });

  it("refuses to deal an app this desktop cannot name, and deals another desktop's app when asked", async () => {
    const dataDir = tempDataDir();
    const settings = settingsOn(dataDir);
    const stand = shell(dataDir);
    const service = await serviceOn(settings, dataDir, () => [], stand, {
      others: () => [app(9)],
    });
    const refused = await service.dealNow(appTarget(4)).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(DealtIconRefusal);
    expect((refused as DealtIconRefusal).reason).toBe("unknown");
    expect(settings.dealtIconsNow().size).toBe(0);
    const theirs = await service.dealNow(appTarget(9));
    expect(theirs.servedBy, "its origin serves it, never this desktop").toBeUndefined();
    await settled(service);
    expect(stand.asked).toEqual([]);
  });
});
