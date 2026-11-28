import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { IndexService } from "../src/agent-index";
import { type IndexFiles, removeCleared } from "../src/index-clear";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import { testRecord } from "./index-record-fixture";

// HD-1 — what an older `index.clear` left on the disk, and (HR-V2, vfs-3b, 2026-11-28; S16 item 3) the door on a
// record of stores. Changed in the open: the folder mover (`setIndexAside`) is retired with the first format-2
// record, since on a record of stores it would sweep `<db>.stores`, the Sparks store in it, with the rest; its four
// rows went with it. What stays is the sweep of the `.cleared-*` folders an older build's clear left, and the door now
// answers `clear-failed` and moves nothing until the clears are wired (vh-6).

let dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function indexDir(): IndexFiles {
  const dir = mkdtempSync(join(tmpdir(), "vf-index-clear-"));
  dirs.push(dir);
  return { dir };
}

/** every path under the folder with its size, in order: what "untouched" is held to */
function listing(dir: string): string[] {
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name);
      const stat = statSync(path);
      out.push(`${relative(dir, path)}${stat.isDirectory() ? "/" : ` ${stat.size}`}`);
      if (stat.isDirectory()) walk(path);
    }
  };
  walk(dir);
  return out;
}

describe("index.clear's files (HD-1, HR-V2)", () => {
  it("removeCleared takes every folder an older build's clear left, and nothing else", async () => {
    const files = indexDir();
    for (const name of [".cleared-1", ".cleared-2"]) {
      mkdirSync(join(files.dir, name, "rosetta.ledger"), { recursive: true });
      writeFileSync(join(files.dir, name, "rosetta.db"), "old");
    }
    writeFileSync(join(files.dir, "enrollment.json"), "{}");
    writeFileSync(join(files.dir, "rosetta.db"), "projection");
    mkdirSync(join(files.dir, "rosetta.db.stores", "sparks"), { recursive: true });
    await removeCleared(files);
    expect(readdirSync(files.dir).sort()).toEqual([
      "enrollment.json",
      "rosetta.db",
      "rosetta.db.stores",
    ]);
    expect(readdirSync(join(files.dir, "rosetta.db.stores"))).toEqual(["sparks"]);
  });

  it("removeCleared over a folder that does not exist does nothing", async () => {
    const files = indexDir();
    await expect(removeCleared({ dir: join(files.dir, "absent") })).resolves.toBeUndefined();
  });

  it("under a record of stores index.clear answers clear-failed and the index folder is untouched, <db>.stores included", async () => {
    const files = indexDir();
    const record = testRecord(join(files.dir, "enrollment.json"), { seeded: true });
    record.publish();
    writeFileSync(join(files.dir, "rosetta.db"), "projection");
    writeFileSync(join(files.dir, "rosetta.db-wal"), "journal");
    mkdirSync(join(files.dir, "rosetta.db.stores", "sparks"), { recursive: true });
    writeFileSync(
      join(files.dir, "rosetta.db.stores", "sparks", "rosetta.db"),
      "the sparks' store",
    );
    mkdirSync(join(files.dir, "daemons"));
    const before = listing(files.dir);
    const health = { phase: "ready", detail: null, pid: 4242, protocolVersion: 30 };
    const index = new IndexService({
      supervisor: {
        health: () => health,
        state: () => ({ ...health, origin: "http://127.0.0.1:1", announce: null }),
      } as unknown as RosettadSupervisor,
      record,
      expectedProtocolVersion: 30,
      files,
    });
    await expect(index.clear()).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "clear-failed" },
    });
    expect(listing(files.dir)).toEqual(before);
  });
});
