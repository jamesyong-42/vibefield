// IN-3 (2026-12-03) — the bytes of an installed app's bundle, decided in installed-apps/bundle.ts: its id, its name in
// the folder, its Info.plist (the four keys Electron's loader reads, as checks C1 and C3 found them), its host file, and
// the code hash and requirement IN-4 checks a connecting app by.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_INSTALL, DESKTOP_APP_ID, InstalledAppHostFile } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  bundleIdOf,
  bundleNameOf,
  cdhashOf,
  codeRequirementOf,
  hostFileOf,
  infoPlistOf,
  numberedName,
  SHIM_ENTITLEMENTS,
} from "../src/main/installed-apps/bundle";

const FOLD = `app:desk-1:${"a".repeat(64)}`;

describe("an installed app's id", () => {
  it("is VibeField's own id, then the fold key's digest, the same every time", () => {
    const id = bundleIdOf(FOLD, false);
    expect(id).toMatch(
      new RegExp(`^${DESKTOP_APP_ID.replace(/\./g, "\\.")}\\.app\\.[0-9a-f]{32}$`),
    );
    expect(bundleIdOf(FOLD, false)).toBe(id);
    expect(bundleIdOf(`${FOLD}b`, false)).not.toBe(id);
  });

  it("is another for a development build, so the two never stand for one another", () => {
    expect(bundleIdOf(FOLD, true)).not.toBe(bundleIdOf(FOLD, false));
    expect(bundleIdOf(FOLD, true).startsWith(APP_INSTALL.DEV_BUNDLE_ID_PREFIX)).toBe(true);
  });
});

describe("an installed app's name in the folder", () => {
  it("keeps a plain title as it is", () => {
    expect(bundleNameOf("Trip Planner")).toBe("Trip Planner");
    expect(bundleNameOf("  Yen   Budget ")).toBe("Yen Budget");
  });

  it("spells no separator, no control character and no hidden file", () => {
    expect(bundleNameOf("Plans/Notes: 2026")).toBe("Plans-Notes- 2026");
    expect(bundleNameOf("a\u0000b\nc")).toBe("a b c");
    expect(bundleNameOf("..hidden")).toBe("hidden");
    expect(bundleNameOf(". . .")).toBe(". .");
  });

  it("cuts a long title at a word, within the bound", () => {
    const title =
      "A really very long title for an app that keeps on going well past the folder's bound";
    const name = bundleNameOf(title);
    expect([...name].length).toBeLessThanOrEqual(APP_INSTALL.NAME_CHARS);
    expect(title.startsWith(name)).toBe(true);
    expect(name.endsWith(" ")).toBe(false);
    expect(title.charAt(name.length)).toBe(" ");
  });

  it("counts a character as one however many code units it takes", () => {
    const name = bundleNameOf("🗺".repeat(APP_INSTALL.NAME_CHARS + 5));
    expect([...name].length).toBe(APP_INSTALL.NAME_CHARS);
  });

  it("is App when nothing of the title is left", () => {
    expect(bundleNameOf("...")).toBe("App");
    expect(bundleNameOf("\u0001")).toBe("App");
  });

  it("takes a number after it for a second app with the same title, within the bound", () => {
    expect(numberedName("Trip Planner", 1)).toBe("Trip Planner");
    expect(numberedName("Trip Planner", 2)).toBe("Trip Planner 2");
    const long = "x".repeat(APP_INSTALL.NAME_CHARS);
    expect([...numberedName(long, 12)].length).toBe(APP_INSTALL.NAME_CHARS);
    expect(numberedName(long, 12).endsWith(" 12")).toBe(true);
  });
});

describe("an installed app's Info.plist", () => {
  const spec = {
    name: "Trip <Planner> & Co",
    bundleId: bundleIdOf(FOLD, false),
    hostPath: "/Applications/VibeField.app",
    hostBundleId: DESKTOP_APP_ID,
    server: APP_INSTALL.SERVER_NAME,
    hostArguments: [APP_INSTALL.LAUNCH_ARG],
    icon: true,
    about: "Made in VibeField, which runs it on this Mac.",
  };

  it("carries the four keys Electron's loader reads, and the app's own name and id", () => {
    const plist = infoPlistOf(spec);
    expect(plist).toContain(
      "<key>ElectronAppShimHostPath</key><string>/Applications/VibeField.app</string>",
    );
    expect(plist).toContain(
      `<key>ElectronAppShimHostBundleIdentifier</key><string>${DESKTOP_APP_ID}</string>`,
    );
    expect(plist).toContain(
      `<key>ElectronAppShimServerName</key><string>${APP_INSTALL.SERVER_NAME}</string>`,
    );
    expect(plist).toContain(
      `<key>ElectronAppShimHostArguments</key><array><string>${APP_INSTALL.LAUNCH_ARG}</string></array>`,
    );
    expect(plist).toContain(
      `<key>CFBundleExecutable</key><string>${APP_INSTALL.EXECUTABLE}</string>`,
    );
    expect(plist).toContain(`<key>CFBundleIdentifier</key><string>${spec.bundleId}</string>`);
    expect(plist).toContain("<key>CFBundlePackageType</key><string>APPL</string>");
    // the name is escaped, never raw markup
    expect(plist).toContain(
      "<key>CFBundleName</key><string>Trip &lt;Planner&gt; &amp; Co</string>",
    );
    expect(plist).toContain(`<key>CFBundleIconFile</key><string>${APP_INSTALL.ICON_NAME}</string>`);
  });

  it("names no icon file when it has none", () => {
    expect(infoPlistOf({ ...spec, icon: false })).not.toContain("CFBundleIconFile");
  });

  it.skipIf(process.platform !== "darwin")("is a property list the system reads", () => {
    const folder = mkdtempSync(join(tmpdir(), "vf-plist-"));
    try {
      const file = join(folder, "Info.plist");
      writeFileSync(file, infoPlistOf(spec));
      execFileSync("/usr/bin/plutil", ["-lint", file]);
      const name = execFileSync(
        "/usr/bin/plutil",
        ["-extract", "CFBundleName", "raw", "-o", "-", file],
        {
          encoding: "utf8",
        },
      );
      expect(name.trim()).toBe(spec.name);
      const args = execFileSync(
        "/usr/bin/plutil",
        ["-extract", "ElectronAppShimHostArguments", "json", "-o", "-", file],
        { encoding: "utf8" },
      );
      expect(JSON.parse(args)).toEqual([APP_INSTALL.LAUNCH_ARG]);
      const entitlements = join(folder, "app.entitlements");
      writeFileSync(entitlements, SHIM_ENTITLEMENTS);
      execFileSync("/usr/bin/plutil", ["-lint", entitlements]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("an installed app's host file", () => {
  const host = {
    hostBundleId: DESKTOP_APP_ID,
    hostPath: "/Applications/VibeField.app",
    server: APP_INSTALL.SERVER_NAME,
  };
  const page = { kind: "page" as const, foldKey: FOLD, appId: "a".repeat(64), device: "desk-1" };

  it("is the contract's shape, the same bytes for the same app and host", () => {
    const text = hostFileOf({ ...host, target: page });
    expect(InstalledAppHostFile.parse(JSON.parse(text))).toMatchObject({
      host: { bundleId: DESKTOP_APP_ID },
      app: page,
    });
    expect(hostFileOf({ ...host, target: { ...page } })).toBe(text);
    const { device: _device, ...here } = page;
    expect(hostFileOf({ ...host, target: here })).not.toContain("device");
  });

  it("names a published app by its id and its desktop, and never a window's extra field", () => {
    const app = {
      kind: "app" as const,
      artifactId: "01HZ0000000000000000000000",
      device: "desk-1",
    };
    const text = hostFileOf({
      ...host,
      target: { ...app, icon: { pattern: "night" } } as typeof app,
    });
    expect(InstalledAppHostFile.parse(JSON.parse(text)).app).toEqual(app);
    expect(text).not.toContain("icon");
  });
});

describe("the code hash and the requirement", () => {
  it("reads the code hash codesign reports", () => {
    const shown = [
      "Executable=/x/Trip Planner.app/Contents/MacOS/vibefield-app",
      "Identifier=com.jamesyong.vibefield.app.0123",
      "CandidateCDHash sha256=abcdef",
      `CDHash=${"c".repeat(40)}`,
      "Signature=adhoc",
    ].join("\n");
    expect(cdhashOf(shown)).toBe("c".repeat(40));
    expect(cdhashOf("Signature=adhoc")).toBeNull();
    expect(cdhashOf(`CDHash=${"c".repeat(39)}`)).toBeNull();
  });

  it("asks for the id VibeField gave and the code hash it signed, both", () => {
    expect(codeRequirementOf({ bundleId: "com.example.app.1", cdhash: "d".repeat(40) })).toBe(
      `identifier "com.example.app.1" and cdhash H"${"d".repeat(40)}"`,
    );
  });
});
