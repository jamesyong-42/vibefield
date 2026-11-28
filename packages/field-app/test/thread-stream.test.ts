// @vitest-environment node
/**
 * HR-V5b (2026-11-27; S18; DESIGN.md §8 "A reply as it arrives") — A REPLY AS IT ARRIVES, the rule (`chat/thread-stream.ts`).
 * What the window holds of each run's streamed reply (the newest frame, a newer message included; a cleared stream
 * leaving 2 s later), and the handoff (S18 as amended 2026-11-28): a message's baseline is the view's newest turn when
 * its first frame was held, or none; in each render, a newest turn of another session with no reply yet takes the
 * message, one of another session that holds a reply hides it, the baseline's session hides it once a reply past the
 * baseline lands, no newest turn draws it, and 2 s after its stream was cleared it leaves. A message the handoff hid is
 * never drawn again. The preview and its row are never both drawn. The frames are the contracts' own fixtures.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SparkTranscriptPartial,
  SparkTranscriptPartialClear,
  SparkTranscriptServerFrame,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  baselineOf,
  PREVIEW_LINGER_MS,
  previewShown,
  type StreamHeld,
  streamAt,
  streamCleared,
  streamHeard,
  streamPreviewOf,
  streamPreviewsOf,
  transcriptStream,
} from "../src/chat/thread-stream";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));

const PARTIAL = SparkTranscriptPartial.parse(fixture("spark-transcript-frame.partial"));
const CLEAR = SparkTranscriptPartialClear.parse(fixture("spark-transcript-frame.partial-clear"));
const NONE: ReadonlyMap<string, StreamHeld> = new Map();
const T0 = Date.parse(PARTIAL.at);

const frame = (over: Partial<SparkTranscriptPartial> = {}): SparkTranscriptPartial => ({
  ...PARTIAL,
  ...over,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("what the window holds of a run's streamed reply (S18)", () => {
  it("reads the contracts' frames: the preview and its clear are frames of the record's socket", () => {
    expect(SparkTranscriptServerFrame.parse(fixture("spark-transcript-frame.partial")).type).toBe(
      "partial",
    );
    expect(CLEAR.run).toBe(PARTIAL.run);
  });

  it("keeps each run's newest frame, a newer message included, and a frame streams again after a clear", () => {
    let held = streamHeard(NONE, frame({ text: "The badge" }));
    held = streamHeard(held, frame({ text: "The badge took its ink" }));
    expect(held.get(PARTIAL.run)?.text).toBe("The badge took its ink");
    held = streamHeard(held, frame({ message: "msg_02", index: 1, text: "Then" }));
    expect(held.get(PARTIAL.run)).toMatchObject({ message: "msg_02", index: 1, text: "Then" });
    held = streamCleared(held, PARTIAL.run, T0);
    expect(held.get(PARTIAL.run)?.clearedAt).toBe(T0);
    held = streamHeard(held, frame({ message: "msg_03", text: "Again" }));
    expect(held.get(PARTIAL.run)?.clearedAt).toBeNull();
    // a clear of a run that holds nothing changes nothing
    expect(streamCleared(held, "run-elsewhere", T0)).toBe(held);
  });

  it("a cleared stream stays 2 s, then leaves", () => {
    const held = streamCleared(streamHeard(NONE, frame()), PARTIAL.run, T0);
    expect(streamAt(held, T0 + PREVIEW_LINGER_MS - 1).has(PARTIAL.run)).toBe(true);
    expect(streamAt(held, T0 + PREVIEW_LINGER_MS).has(PARTIAL.run)).toBe(false);
  });
});

describe("the handoff (S18): the preview and its row are never both drawn", () => {
  const S1 = { sessionId: "s1", lastReplyOrdinal: 845 };

  it("takes a message's baseline when its first frame is held, keeps it while the message grows, and a new message takes its own", () => {
    let held = streamHeard(NONE, frame({ text: "The badge" }));
    let previews = streamPreviewsOf(held, new Map(), S1);
    expect(previews.get(PARTIAL.run)?.baseline).toEqual({ sessionId: "s1", lastReplyOrdinal: 845 });
    held = streamHeard(held, frame({ text: "The badge took" }));
    previews = streamPreviewsOf(held, previews, { sessionId: "s1", lastReplyOrdinal: 846 });
    expect(previews.get(PARTIAL.run)?.baseline.lastReplyOrdinal).toBe(845);
    held = streamHeard(held, frame({ message: "msg_02", index: 1, text: "Then" }));
    previews = streamPreviewsOf(held, previews, { sessionId: "s1", lastReplyOrdinal: 846 });
    expect(previews.get(PARTIAL.run)?.baseline.lastReplyOrdinal).toBe(846);
    // nothing changed: the same previews, so the thread draws nothing again
    expect(streamPreviewsOf(held, previews, S1)).toBe(previews);
    // a run no longer held leaves
    expect(streamPreviewsOf(NONE, previews, S1).size).toBe(0);
  });

  it("is drawn while the view's newest turn is the baseline's, and not in the render whose newest turn holds a reply past it", () => {
    const [preview] = streamPreviewsOf(streamHeard(NONE, frame()), new Map(), S1).values();
    if (preview === undefined) throw new Error("no preview");
    expect(previewShown(preview, S1, T0)).toBe(true);
    expect(previewShown(preview, { sessionId: "s1", lastReplyOrdinal: 846 }, T0)).toBe(false);
    // another session whose newest turn holds a reply: the conversation moved on (S18 as amended 2026-11-28, rule 2;
    // this read `{s2, null}` while any other session hid it, and a new session's first reply now stands, rule 1)
    expect(previewShown(preview, { sessionId: "s2", lastReplyOrdinal: 3 }, T0)).toBe(false);
  });

  it("a new session takes the message: drawn in the render the view names it with no reply, and gone once its reply lands", () => {
    // (a) a baseline in s1, then the view's newest turn is s2's, which holds no reply yet
    const held = streamHeard(NONE, frame());
    let previews = streamPreviewsOf(held, new Map(), S1);
    const s2 = { sessionId: "s2", lastReplyOrdinal: null };
    // judged in that same render, against its own newest turn, before the thread keeps anything of it
    expect(streamPreviewOf(previews, s2, T0)?.text).toBe(PARTIAL.text);
    previews = streamPreviewsOf(held, previews, s2);
    expect(previews.get(PARTIAL.run)?.baseline).toEqual({
      sessionId: "s2",
      lastReplyOrdinal: null,
    });
    expect(streamPreviewOf(previews, s2, T0)?.text).toBe(PARTIAL.text);
    const landed = { sessionId: "s2", lastReplyOrdinal: 3 };
    expect(streamPreviewOf(previews, landed, T0)).toBeNull();
  });

  it("a message held while no view is drawn stands when the view first names a turn with no reply, and leaves when its reply lands", () => {
    // (b) a baseline of none, then `{s1, null}`, then `{s1, 5}`
    const held = streamHeard(NONE, frame());
    let previews = streamPreviewsOf(held, new Map(), null);
    expect(previews.get(PARTIAL.run)?.baseline).toEqual(baselineOf(null));
    expect(streamPreviewOf(previews, null, T0)?.text).toBe(PARTIAL.text);
    const first = { sessionId: "s1", lastReplyOrdinal: null };
    expect(streamPreviewOf(previews, first, T0)?.text).toBe(PARTIAL.text);
    previews = streamPreviewsOf(held, previews, first);
    expect(streamPreviewOf(previews, first, T0)?.text).toBe(PARTIAL.text);
    expect(streamPreviewOf(previews, { sessionId: "s1", lastReplyOrdinal: 5 }, T0)).toBeNull();
  });

  it("a message the handoff hid is never drawn again: not when the view goes, not as it grows; only a newer message starts afresh", () => {
    // (c) a baseline of none, then the view names a turn that holds a reply: its row may already be drawn
    let held = streamHeard(NONE, frame());
    let previews = streamPreviewsOf(held, new Map(), null);
    const replied = { sessionId: "s1", lastReplyOrdinal: 845 };
    expect(streamPreviewOf(previews, replied, T0)).toBeNull();
    previews = streamPreviewsOf(held, previews, replied);
    // the view goes (no chain drawn): still hidden
    previews = streamPreviewsOf(held, previews, null);
    expect(streamPreviewOf(previews, null, T0)).toBeNull();
    // the same message grows: still hidden
    held = streamHeard(held, frame({ text: `${PARTIAL.text}, and more` }));
    previews = streamPreviewsOf(held, previews, null);
    expect(streamPreviewOf(previews, null, T0)).toBeNull();
    previews = streamPreviewsOf(held, previews, replied);
    expect(streamPreviewOf(previews, replied, T0)).toBeNull();
    // a newer message of the run is judged afresh
    held = streamHeard(held, frame({ message: "msg_02", index: 1, text: "Then" }));
    previews = streamPreviewsOf(held, previews, replied);
    expect(streamPreviewOf(previews, replied, T0)?.text).toBe("Then");
  });

  it("a message first held before the row of the one before it lands is hidden when that row lands (the accepted limit)", () => {
    // (e) as the thread composes the functions, one session, one turn: msg_02's first frame held before msg_01's row
    const at = (ms: number) => new Date(T0 + ms).toISOString();
    const draws: (string | null)[] = [];
    let held: ReadonlyMap<string, StreamHeld> = NONE;
    let previews: ReturnType<typeof streamPreviewsOf> = new Map();
    const step = (latest: { sessionId: string; lastReplyOrdinal: number | null }) => {
      previews = streamPreviewsOf(held, previews, latest);
      draws.push(streamPreviewOf(previews, latest, T0)?.text ?? null);
    };
    held = streamHeard(held, frame({ message: "msg_01", text: "First message", at: at(0) }));
    step({ sessionId: "s1", lastReplyOrdinal: 10 });
    held = streamHeard(held, frame({ message: "msg_02", index: 1, text: "Second", at: at(100) }));
    step({ sessionId: "s1", lastReplyOrdinal: 10 });
    // msg_01's row lands
    step({ sessionId: "s1", lastReplyOrdinal: 11 });
    held = streamHeard(
      held,
      frame({ message: "msg_02", index: 1, text: "Second, grown", at: at(200) }),
    );
    step({ sessionId: "s1", lastReplyOrdinal: 11 });
    // msg_02's row lands
    step({ sessionId: "s1", lastReplyOrdinal: 12 });
    expect(draws).toEqual(["First message", "Second", null, null, null]);
  });

  it("a newest turn with no reply yet keeps it drawn until its first reply lands", () => {
    const noReply = { sessionId: "s1", lastReplyOrdinal: null };
    const [preview] = streamPreviewsOf(streamHeard(NONE, frame()), new Map(), noReply).values();
    if (preview === undefined) throw new Error("no preview");
    expect(previewShown(preview, noReply, T0)).toBe(true);
    expect(previewShown(preview, { sessionId: "s1", lastReplyOrdinal: 12 }, T0)).toBe(false);
  });

  it("a message first held before the view told its newest turn is drawn while it tells none, and never beside a row it may hold", () => {
    // S18 as amended 2026-11-28: this said a turn with no reply hid it too; such a turn now takes it (rule 1)
    const [preview] = streamPreviewsOf(streamHeard(NONE, frame()), new Map(), null).values();
    if (preview === undefined) throw new Error("no preview");
    expect(preview.baseline).toEqual(baselineOf(null));
    expect(previewShown(preview, null, T0)).toBe(true);
    expect(previewShown(preview, { sessionId: "s1", lastReplyOrdinal: null }, T0)).toBe(true);
    expect(previewShown(preview, { sessionId: "s1", lastReplyOrdinal: 845 }, T0)).toBe(false);
  });

  it("a cleared stream is drawn 2 s more while its row has not landed", () => {
    const held = streamCleared(streamHeard(NONE, frame()), PARTIAL.run, T0);
    const [preview] = streamPreviewsOf(held, new Map(), S1).values();
    if (preview === undefined) throw new Error("no preview");
    expect(previewShown(preview, S1, T0 + PREVIEW_LINGER_MS - 1)).toBe(true);
    expect(previewShown(preview, S1, T0 + PREVIEW_LINGER_MS)).toBe(false);
  });

  it("draws the newest frame of the runs held", () => {
    let held = streamHeard(
      NONE,
      frame({ run: "run-a", text: "older", at: new Date(T0).toISOString() }),
    );
    held = streamHeard(
      held,
      frame({ run: "run-b", text: "newer", at: new Date(T0 + 1_000).toISOString() }),
    );
    const previews = streamPreviewsOf(held, new Map(), S1);
    expect(streamPreviewOf(previews, S1, T0)?.text).toBe("newer");
    expect(streamPreviewOf(new Map(), S1, T0)).toBeNull();
  });
});

describe("the reader's stream (what the thread subscribes to)", () => {
  it("says each change, lets a cleared run leave 2 s later, and once disposed says its emptying and nothing more", async () => {
    vi.useFakeTimers({ now: T0 });
    const stream = transcriptStream();
    const heard = vi.fn();
    stream.subscribe(heard);
    const first = stream.current();
    stream.heard(frame());
    expect(heard).toHaveBeenCalledTimes(1);
    expect(stream.current()).not.toBe(first);
    const held = stream.current();
    // asked again with nothing changed: the same map
    expect(stream.current()).toBe(held);
    stream.cleared(PARTIAL.run);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(stream.current().get(PARTIAL.run)?.clearedAt).toBe(T0);
    await vi.advanceTimersByTimeAsync(PREVIEW_LINGER_MS);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(stream.current().size).toBe(0);
    stream.heard(frame({ run: "run-a" }));
    stream.heard(frame({ run: "run-b" }));
    stream.clearedAll();
    const clearedAt = Date.now();
    expect([...stream.current().values()].map((each) => each.clearedAt)).toEqual([
      clearedAt,
      clearedAt,
    ]);
    const before = heard.mock.calls.length;
    stream.dispose();
    expect(heard).toHaveBeenCalledTimes(before + 1);
    expect(stream.current().size).toBe(0);
    stream.heard(frame());
    await vi.advanceTimersByTimeAsync(PREVIEW_LINGER_MS);
    expect(heard).toHaveBeenCalledTimes(before + 1);
  });

  it("a timer that fires while the clock reads short of 2 s since the clear arms again for the time left", async () => {
    // 2026-11-28: the reader's clock and the timer's are not one; a timer that fired while the clock read 1,999 ms
    // since the clear left the cleared reply held, and armed nothing more, so it stood until the next frame
    vi.useFakeTimers({ now: T0 });
    let clock = T0;
    const stream = transcriptStream(() => clock);
    stream.heard(frame());
    stream.cleared(PARTIAL.run);
    clock = T0 + PREVIEW_LINGER_MS - 1;
    await vi.advanceTimersByTimeAsync(PREVIEW_LINGER_MS);
    expect(stream.current().has(PARTIAL.run)).toBe(true);
    clock = T0 + PREVIEW_LINGER_MS;
    await vi.advanceTimersByTimeAsync(1);
    expect(stream.current().has(PARTIAL.run)).toBe(false);
    // nothing cleared is held: nothing more is armed
    expect(vi.getTimerCount()).toBe(0);
    stream.dispose();
  });
});
