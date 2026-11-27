// @vitest-environment node
/**
 * HR-V5 (2026-11-27; S19.2, S10.6) — THE THREAD'S ASSET SOURCE. Given a media door, the asset source answers a
 * video's address (MP4 or QuickTime alone) and says it may be asked before play (`mediaFirstFrame`), so the shared
 * view draws a video's first frame and plays it in place. Without one nothing changes: History's room is asked for no
 * address and reads a video whole on play, as before.
 */

import type { AssetRef, RosettaClient } from "@vibefield/rosetta-protocol";
import { describe, expect, it } from "vitest";
import { mediaDoorOver } from "../src/chat/thread-media";
import { assetSourceOver } from "../src/history/asset-source";

const member = (media_type: string, extension: string, digest = "c".repeat(64)): AssetRef =>
  ({
    digest,
    media_type,
    byte_len: 57_671_680,
    url: `/api/assets/${digest}.${extension}`,
  }) as AssetRef;

const MP4 = member("video/mp4", "mp4");
const MOV = member("video/quicktime", "mov", "d".repeat(64));
const WEBM = member("video/webm", "webm", "e".repeat(64));
const PNG = member("image/png", "png", "f".repeat(64));

/** A media door that answers every member it is asked for, and says which it was asked for. */
function door() {
  const asked: string[] = [];
  return {
    asked,
    urlOf: (asset: AssetRef) => {
      asked.push(asset.media_type);
      return `http://127.0.0.1:52811${asset.url}`;
    },
  };
}

const noSessions = { anyClient: () => null };

describe("the asset source with a media door (S19.2)", () => {
  it("answers a video's address for MP4 and QuickTime alone, and says it may be asked before play", () => {
    const media = door();
    const source = assetSourceOver(noSessions, { media });
    expect(source.mediaFirstFrame).toBe(true);
    expect(source.mediaAssetUrl?.(MP4)).toBe(`http://127.0.0.1:52811${MP4.url}`);
    expect(source.mediaAssetUrl?.(MOV)).toBe(`http://127.0.0.1:52811${MOV.url}`);
    expect(source.mediaAssetUrl?.(WEBM)).toBeNull();
    expect(source.mediaAssetUrl?.(PNG)).toBeNull();
    // a member that is not a video is never handed to the door
    expect(media.asked).toEqual(["video/mp4", "video/quicktime"]);
  });

  it("answers null where the door has no address (no lease open)", () => {
    const source = assetSourceOver(noSessions, { media: { urlOf: () => null } });
    expect(source.mediaAssetUrl?.(MP4)).toBeNull();
  });

  it("keeps History's room as it was without one: no address, no first frame, a video read whole on play", () => {
    const source = assetSourceOver(noSessions);
    expect(source.mediaAssetUrl).toBeUndefined();
    expect(source.mediaFirstFrame).toBeUndefined();
    expect("mediaAssetUrl" in source).toBe(false);
  });
});

describe("the thread's media door (S19.5's address, no credential in it)", () => {
  it("asks whichever of the thread's leases is open for rosetta's own address of the member", () => {
    const client = {
      mediaAssetUrl: (asset: AssetRef) => `http://127.0.0.1:52811${asset.url}`,
    } as unknown as RosettaClient;
    let open: RosettaClient | null = null;
    const media = mediaDoorOver({ anyClient: () => open });
    expect(media.urlOf(MP4)).toBeNull();
    open = client;
    const url = media.urlOf(MP4);
    expect(url).toBe(`http://127.0.0.1:52811/api/assets/${"c".repeat(64)}.mp4`);
    expect(url).not.toMatch(/grant|token|authorization/iu);
  });
});
