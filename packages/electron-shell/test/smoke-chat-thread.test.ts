/**
 * smoke:godview's rung 11m (SP-1d, TH-1, TH-2; testing/smoke.ts), held in the source. The keyboard reaches Chat's draft
 * as every field in that smoke takes it: `sendInputEvent` runs none of Chromium's default actions, so a synthesized
 * press on the draft does not focus it: it blurs it to the body, where the frame stops every key under a cover
 * (`focusDeck`'s comment; run92b, 2026-11-01). The rung focuses the window and its contents first, then PLACES the focus
 * on the draft, and never presses it. Since TH-1 Send goes the send road (no pane, no Return pressed for it), and since
 * TH-2 the rung presses the head's Jump to after a split and focuses the shell's pane again before 11h.
 * HR-V5 (2026-11-28; S10.5, S17, S23.3): the thread follows History. The rung reads the shared conversation view's rows
 * (rosetta's own reply row, the pictures' figures, the videos' tiles, its session rows), counts a row by its key, and
 * after the card clears the session and sends the media line, then holds the thread to both sessions in order and
 * fieldd's index to both, with no bring-in asked anywhere in the rung.
 * prf-9's mend (2026-11-30; S10.5, S10.6): the stub's picture and video are one reply's media, which the view draws as
 * ONE rail (HR-D29 (a)), the video a `figure.tr-att__video` inside it. The rung reads them through
 * `smoke-thread-media.ts`, whose own text is run here over trees the room draws. A run that configures no index (row
 * 35) holds no session of the spark, so the rung reads the thread's Not available line in the reply's place, said,
 * not failed, and leaves the spine (5b) to a run with one.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { THREAD_MEDIA } from "../src/testing/smoke-thread-media";
import { threadUnavailableWords } from "../src/testing/smoke-thread-words";

const smoke = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "testing", "smoke.ts"),
  "utf8",
);

/** 11m's own rows in smoke.ts: from its heading to 11h's, which follows it. */
function rung11m(source: string): string {
  const start = source.indexOf("// 11m. CHAT'S THREAD AND COMPOSER");
  const end = source.indexOf("// 11h. THE LINE'S KEYS");
  if (start < 0 || end < start) throw new Error("no 11m before 11h in smoke.ts");
  return source.slice(start, end);
}

/** A press on the draft: `pressAt` aimed at `.vf-chat-input`. */
const PRESS_ON_DRAFT = /pressAt\(\s*["'`]\.vf-chat-input["'`]\s*\)/u;

describe("11m gives Chat's draft the keyboard as focusDeck gives a pane", () => {
  const rung = rung11m(smoke);

  it("never presses the draft for its focus: a synthesized press blurs it", () => {
    expect(PRESS_ON_DRAFT.test(rung)).toBe(false);
  });

  it("focuses the window and its contents, then places the focus in the draft, before the first key", () => {
    const window = rung.indexOf("win.focus();");
    const contents = rung.indexOf("win.webContents.focus();");
    const placed = rung.indexOf("executeJavaScript(PLACE_IN_DRAFT)");
    const typed = rung.indexOf("await typeKeys(nonce)");
    expect(window).toBeGreaterThanOrEqual(0);
    expect(contents).toBeGreaterThan(window);
    expect(placed).toBeGreaterThan(contents);
    expect(typed).toBeGreaterThan(placed);
  });

  it("would see a press on the draft if it were there (the scan is not blind)", () => {
    expect(PRESS_ON_DRAFT.test('        await pressAt(".vf-chat-input");\n')).toBe(true);
    expect(PRESS_ON_DRAFT.test('        await pressAt(".vf-chat-send");\n')).toBe(false);
  });
});

describe("11m on the send road, then the head's Jump to (TH-1; TH-2)", () => {
  const rung = rung11m(smoke);

  it("presses no Return for Send and pastes into no pane: fieldd delivers the line", () => {
    expect(rung).not.toContain('pressKeyOnce("Return")');
    expect(rung).not.toContain(".vf-chat-pane");
    expect(rung).not.toMatch(/startsWith\("Pasted into"\)/u);
  });

  it("splits the deck, presses Jump to in Chat, holds the deck to GV-D4's mirror, then focuses the shell again", () => {
    const split = rung.indexOf("pressChord(win, SPLIT_CHORD.key, SPLIT_CHORD.shift)");
    const press = rung.indexOf(`pressAt('.vf-chat-thread-acts button[data-act="jump"]')`);
    const mirrored = rung.indexOf(`mirroredInto("Chat's Jump to", split, jumped, floor)`);
    const refocus = rung.lastIndexOf("await focusPane(win, shell)");
    expect(split).toBeGreaterThanOrEqual(0);
    expect(press).toBeGreaterThan(split);
    expect(mirrored).toBeGreaterThan(press);
    expect(refocus).toBeGreaterThan(mirrored);
    // the spark's floor session is fieldd's word for its run, never the deck's
    expect(rung).toContain('opts.handle.client.request("agent.list", {})');
  });
});

describe("11m follows the thread: the shared view's rows, counted by key (HR-V5)", () => {
  const rung = rung11m(smoke);

  it("reads the view's own rows: its state, rosetta's reply row, your bubble either way, the session rows and the media", () => {
    for (const selector of [
      ".tr-conv[data-conv-state]",
      ".tr-conv__reply",
      '[data-row="you"], .tr-conv__you',
      '[data-conv-row="boundary"][data-key^="b:"]',
    ])
      expect(rung, selector).toContain(selector);
    // the media through their one reader: the rails, the lone videos' tiles and the videos inside a rail
    expect(rung).toMatch(/const \{ pictures, videos \} = \$\{THREAD_MEDIA\}\(flow\);/u);
    for (const selector of ["figure.tr-conv-media", "figure.tr-conv-video", "figure.tr-att__video"])
      expect(THREAD_MEDIA, selector).toContain(selector);
    // the record's reply row is no longer what the person reads: the view's is
    expect(rung).not.toContain('[data-row="reply"] .vf-chat-reply-text');
  });

  it("counts a row by its key, never by how many elements stand (a re-attach may draw a turn again)", () => {
    expect(rung).toContain('closest("[data-conv-row][data-key]")');
    expect(rung).toContain("const byKey = (rows) =>");
    expect(rung).toMatch(/byKey\(\[\.\.\.flow\.querySelectorAll\("\.tr-conv__reply"\)\]/u);
  });

  it("after the card and before Jump to: /clear, then the media line carrying this rung's nonce, by fieldd's own door", () => {
    const card = rung.indexOf('chatThread["the card"]');
    const cleared = rung.indexOf('await givenLine("/clear", "/clear")');
    const media = rung.indexOf('await givenLine("media line", mediaLine)');
    const followed = rung.indexOf("const followed = await untilThread(");
    const jump = rung.indexOf("// 6. Jump to");
    expect(card).toBeGreaterThanOrEqual(0);
    expect(cleared).toBeGreaterThan(card);
    expect(media).toBeGreaterThan(cleared);
    expect(followed).toBeGreaterThan(media);
    expect(jump).toBeGreaterThan(followed);
    expect(rung).toContain("const mediaLine = `${TYPED_AGENT_MEDIA} ${nonce}`;");
    expect(rung).toContain('opts.handle.client.request("compose.sparks.say", {');
  });

  it("holds the thread to both sessions in order, each with its reply, one picture and one video tile", () => {
    expect(rung).toContain("new Set(facts.sessions).size >= 2");
    expect(rung).toContain("facts.replySessions[0] !== facts.replySessions[1]");
    expect(rung).toMatch(
      /facts\.sessions\.indexOf\(facts\.replySessions\[0\] \?\? ""\) <\s+facts\.sessions\.indexOf\(facts\.replySessions\[1\] \?\? ""\)/u,
    );
    expect(rung).toContain("followed.pictures !== 1 || followed.videos.length !== 1");
  });

  it("asks fieldd's index for the sessions under the spark's folder, and asks no bring-in anywhere in the rung", () => {
    expect(rung).toContain(
      'opts.handle.client.request("index.sessions", { scope: "local", limit: 500 })',
    );
    expect(rung).toContain('opts.handle.client.request("compose.sparks.list", {})');
    expect(rung).not.toContain("index.enroll");
  });
});

/** A figure as the room draws it: its classes, its attributes, its children. Enough of an element for the reader. */
interface Figure {
  readonly classes: readonly string[];
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly Figure[];
}

const figure = (
  classes: string[],
  attributes: Record<string, string> = {},
  children: Figure[] = [],
): Figure => ({ classes, attributes, children });

/** The element the reader is handed: `querySelectorAll("figure.<class>")` over its descendants, and `getAttribute`. */
function element(node: Figure): unknown {
  const below = (from: Figure): Figure[] =>
    from.children.flatMap((child) => [child, ...below(child)]);
  return {
    getAttribute: (name: string) => node.attributes[name] ?? null,
    querySelectorAll: (selector: string) => {
      const match = /^figure\.([\w-]+)$/u.exec(selector);
      if (match === null) throw new Error(`the reader asked for ${selector}`);
      return below(node)
        .filter((each) => each.classes.includes(match[1] ?? ""))
        .map(element);
    },
  };
}

/** The reader's own text, run over `flow`. */
const readMedia = (flow: Figure | null): { pictures: number; videos: string[] } =>
  new Function(`return ${THREAD_MEDIA};`)()(flow === null ? null : element(flow));

const flowOf = (...replies: Figure[]): Figure => figure(["vf-chat-flow"], {}, replies);
const picture = (id: string): Figure => figure([], { "data-attachment-id": id });
const videoFace = (id: string, phase: string): Figure =>
  figure(["tr-att__video"], { "data-attachment-id": id, "data-video": phase });

describe("11m's media reader, run over what the room draws (S10.5, S10.6)", () => {
  it("reads the stub's picture and video, ONE rail of two, as one picture and one video", () => {
    const rail = figure(["tr-conv-media"], { "data-count": "2" }, [
      picture("a1"),
      videoFace("a2", "idle"),
    ]);
    expect(readMedia(flowOf(rail))).toEqual({ pictures: 1, videos: ["idle"] });
  });

  it("counts a lone video once: the room's tile wraps a video face of its own", () => {
    const tile = figure(["tr-conv-video"], { "data-video": "idle", "data-attachment-id": "a3" }, [
      videoFace("a3", "idle"),
    ]);
    expect(readMedia(flowOf(tile))).toEqual({ pictures: 0, videos: ["idle"] });
  });

  it("reads a lone picture, a rail of one, and a rail of pictures and videos across replies", () => {
    const one = figure(["tr-conv-media"], { "data-count": "1", "data-attachment-id": "b1" });
    const many = figure(["tr-conv-media"], { "data-count": "5" }, [
      picture("c1"),
      videoFace("c2", "loading"),
      picture("c3"),
      videoFace("c4", "ready"),
      picture("c5"),
    ]);
    expect(readMedia(flowOf(one, many))).toEqual({ pictures: 4, videos: ["loading", "ready"] });
  });

  it("reads nothing where no flow is drawn", () => {
    expect(readMedia(null)).toEqual({ pictures: 0, videos: [] });
  });
});

describe("11m with no index configured: the thread says so, said, not failed (prf-9's mend; row 35)", () => {
  const rung = rung11m(smoke);

  it("asks fieldd's health once Delivered stands, and branches on an unconfigured index", () => {
    const delivered = rung.indexOf("const delivered = await untilThread(");
    const health = rung.indexOf('opts.handle.client.request("system.health")');
    const branch = rung.indexOf('const noIndex = health.rosettad.phase === "unconfigured";');
    expect(delivered).toBeGreaterThanOrEqual(0);
    expect(health).toBeGreaterThan(delivered);
    expect(branch).toBeGreaterThan(health);
  });

  it("waits for the thread's Not available line in the reply's place, and draws no reply row", () => {
    const branch = rung.indexOf("if (noIndex) {");
    const said = rung.indexOf("(facts) => facts.unavailable === threadUnavailableWords(name),");
    const replied = rung.indexOf('"the agent\'s reply drawn in the flow"');
    expect(branch).toBeGreaterThanOrEqual(0);
    expect(said).toBeGreaterThan(branch);
    expect(replied).toBeGreaterThan(said);
    expect(rung).toContain("if (said.replies !== 0)");
    expect(rung).toContain("said, not failed: the agent index is unconfigured");
    expect(rung).toContain("if (settled.replies !== (noIndex ? 0 : 1))");
    // the line is read where the thread draws it
    expect(rung).toContain(`'[data-row="unavailable"] .vf-chat-unavailable-line'`);
  });

  it("holds the first line alone and no Try again with no index, and no Not available over a reply with one (2026-11-30)", () => {
    // the second line and Try again are read where the thread draws them
    expect(rung).toContain(`'[data-row="unavailable"] .vf-chat-unavailable-sub'`);
    expect(rung).toContain(`'[data-row="unavailable"] [data-act="retry"]'`);
    // the no-index arm: after the first line is said, a second line or a Try again is red
    const branch = rung.indexOf("if (noIndex) {");
    const said = rung.indexOf("(facts) => facts.unavailable === threadUnavailableWords(name),");
    const sub = rung.indexOf("if (said.unavailableSub !== null)");
    const retry = rung.indexOf("if (said.unavailableRetry)");
    const other = rung.indexOf("} else {", said);
    expect(sub).toBeGreaterThan(said);
    expect(retry).toBeGreaterThan(said);
    expect(sub).toBeLessThan(other);
    expect(retry).toBeLessThan(other);
    expect(branch).toBeLessThan(said);
    // the other arm: Not available standing at the reply is red
    const replied = rung.indexOf('"the agent\'s reply drawn in the flow"');
    const none = rung.indexOf("if (replied.unavailable !== null)");
    expect(none).toBeGreaterThan(replied);
    expect(none).toBeLessThan(rung.indexOf("// 5. A card from the hand"));
  });

  it("leaves the spine to a run with an index: 5b's lines stand in the branch's other arm", () => {
    const spine = rung.indexOf("// 5b. The spine");
    const skipped = rung.indexOf("if (noIndex) {", spine);
    const cleared = rung.indexOf('await givenLine("/clear", "/clear")');
    const jump = rung.indexOf("// 6. Jump to");
    expect(spine).toBeGreaterThanOrEqual(0);
    expect(skipped).toBeGreaterThan(spine);
    expect(rung.indexOf("} else {", skipped)).toBeLessThan(cleared);
    expect(cleared).toBeGreaterThan(skipped);
    expect(jump).toBeGreaterThan(cleared);
  });

  it("reads field-app's own words: THREAD_WORDS.unavailable's sentence, as DESIGN.md gives it", () => {
    const words = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../field-app/src/chat/thread-words.ts"),
      "utf8",
    );
    const said = /unavailable: \(name: string\) => `\$\{name\}([^`]*)`/u.exec(words)?.[1];
    expect(said).toBe(threadUnavailableWords(""));
    const design = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../DESIGN.md"),
      "utf8",
    );
    expect(design).toContain(`"${threadUnavailableWords("Vela")}"`);
  });
});
