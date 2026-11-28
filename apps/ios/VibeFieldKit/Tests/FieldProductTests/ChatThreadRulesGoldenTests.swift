import Foundation
import Testing

@testable import FieldProduct

// HR-V7 (2026-11-27; S20) — the thread's two rules on the phone (`ChatThreadRules`). The goldens' suite (every
// `chat-thread.*.golden.json` field-app writes, mirrored in `Fixtures/chat-thread/`) joins this file with the mirrors,
// copied from VibeField's line once the Mac's mend of the spine is on it (LEAD-DECISIONS-3 §J2, §K). Until then the
// amended halves of the two rules are held by their own cases, below.

/// HR-V7 (2026-11-27; S20.1 and S20.2 as the lead amended them) — the two rules' amended halves, built to the seam's
/// rows ahead of the Mac's goldens for them (`member-prompt`, `failed-unheld`, written by field-app and mirrored when
/// they are on the line).
@Suite("HR-V7 — the two rules as amended: a member prompt, the record's failed line")
struct ChatThreadRulesAmendedTests {
  static let at: Int64 = 1_795_600_000_000

  static func spark(working: Bool = false) -> ChatThreadSpark {
    ChatThreadSpark(
      facts: ChatFlowSpark(
        name: "Vela", seed: 7, status: .ready, turnedAt: "2026-11-02T09:05:00.000Z", isNew: false, awake: true,
        blocked: false, waiting: false, working: working),
      historyClearedAt: nil, live: nil)
  }

  static func say(_ key: String, _ text: String, at: Int64) -> ChatThreadSay {
    ChatThreadSay(
      key: key, at: at, text: text, chips: [], state: "delivered", deliveredAt: nil, anchor: at, receipt: nil,
      pending: false)
  }

  /// A record failed line of the one session the flow reads.
  static func failed(_ key: String, at: Int64) -> ChatThreadFact {
    .failed(ChatThreadFailedLine(key: key, at: at, words: ChatFlowWords.failed("Vela"), session: "s1"))
  }

  static func turn(_ key: String, from: Int64, to: Int64?, state: String, prompt: String? = nil) -> ChatThreadTurn {
    ChatThreadTurn(
      key: key, firstAt: from, lastAt: to, prompt: prompt.map { ChatThreadTurn.Prompt(at: from, text: $0) },
      parts: [.reply(row: "\(key)-r", at: to)], state: state)
  }

  /// The flow over one session's turns and the given facts, folded; the spine names the one session.
  static func flow(_ turns: [ChatThreadTurn], _ facts: [ChatThreadFact]) -> [ChatThreadFlowItem] {
    let conversation = ChatThreadConversation(
      index: 0, runs: ["r1"], sessions: ["s1"], startedAt: "", unbound: [], read: true)
    let spine = ChatThreadSpine(
      conversations: [conversation], chain: ["s1"], runs: ["r1"], conversationOf: ["s1": conversation], hidden: 0,
      pending: false)
    let reading = SparkTranscriptReading.ready(
      runs: [SparkTranscriptRun(runtimeRunId: "r1", startedAt: "2026-11-27T10:00:00.000Z", fresh: true)],
      lines: [:], dropped: 0, whole: false)
    return ChatThreadRules.flow(
      ChatThreadFlowInput(
        spark: spark(), reading: reading, spine: spine, facts: facts, turns: ["s1": turns], now: at + 60_000,
        locale: Locale(identifier: "en_US_POSIX"), timeZone: TimeZone(identifier: "UTC") ?? .gmt))
  }

  static func failedKeys(_ flow: [ChatThreadFlowItem]) -> [String] {
    flow.compactMap { item in
      guard case .failed(let key, let from, _) = item else { return nil }
      return "\(key)@\(from.rawValue)"
    }
  }

  @Test("S20.1 — a member prompt's preview matches a say whose words begin with it, its last character dropped first")
  func memberPrompt() {
    let whole = "Read every file under src and tell me which tests cover the composer"
    let preview = String(whole.prefix(31))  // "Read every file under src and t": cut inside a word
    let prompts = [ChatThreadPrompt(key: "t:s1:t1", text: preview, at: Self.at + 1_000, preview: true)]
    let matched = ChatThreadRules.ownPrompts(prompts, [Self.say("say:1", whole, at: Self.at)])
    #expect(matched["t:s1:t1"]?.key == "say:1")
    // the same preview held as whole words matches nothing: an inline prompt is matched by equal words
    let inline = [ChatThreadPrompt(key: "t:s1:t1", text: preview, at: Self.at + 1_000, preview: false)]
    #expect(ChatThreadRules.ownPrompts(inline, [Self.say("say:1", whole, at: Self.at)]).isEmpty)
    // a say whose words do not begin with the preview's, or one past two minutes, matches nothing
    #expect(ChatThreadRules.ownPrompts(prompts, [Self.say("say:2", "Something else " + whole, at: Self.at)]).isEmpty)
    #expect(ChatThreadRules.ownPrompts(prompts, [Self.say("say:3", whole, at: Self.at - 200_000)]).isEmpty)
    // a preview cut inside a paste wrapper matches nothing: its wrapper is never whole
    let pasted = "<pasted_content id=\"p1\">\n" + whole
    let wrapped = [ChatThreadPrompt(key: "t:s1:t1", text: pasted, at: Self.at + 1_000, preview: true)]
    #expect(ChatThreadRules.ownPrompts(wrapped, [Self.say("say:4", whole, at: Self.at)]).isEmpty)
    // nearest first: of two says that begin with the preview, the nearer takes the prompt
    let two = ChatThreadRules.ownPrompts(
      prompts, [Self.say("say:far", whole, at: Self.at - 60_000), Self.say("say:near", whole, at: Self.at + 900)])
    #expect(two["t:s1:t1"]?.key == "say:near")
  }

  @Test("S20.1 — a member prompt in a turn's JSON reads its preview, and an inline one its words")
  func memberPromptRead() throws {
    let member: JSONValue = .object([
      "key": .string("t1"), "first_at": .int(Self.at), "last_at": .int(Self.at),
      "prompt": .object([
        "at": .int(Self.at),
        "body": .object([
          "type": .string("user"),
          "text": .object(["type": .string("member"), "preview": .string("Read every"), "len": .int(40_000)]),
        ]),
      ]),
      "parts": .array([]), "parts_omitted": .int(0), "outcome": .object(["state": .string("finished")]),
    ])
    let turn = try ChatThreadTurn(json: member)
    #expect(turn.prompt == ChatThreadTurn.Prompt(at: Self.at, text: "Read every", preview: true))
    #expect(ChatThreadRules.prompt(session: "s1", turn: turn)?.preview == true)
  }

  @Test("S20.2 — an open turn's span has no end: the record's failed line after its last activity is drawn after it")
  func openTurnDrawsTheRecord() {
    let open = Self.turn("t1", from: Self.at, to: Self.at + 1_000, state: "open")
    let flow = Self.flow([open], [Self.failed("failed:r1:9", at: Self.at + 30_000)])
    #expect(Self.failedKeys(flow) == ["failed:r1:9@record"])
    // the line stands right after the turn's own rows
    let keys = flow.map(\.key)
    #expect(keys.firstIndex(of: "failed:r1:9") == (keys.firstIndex(of: "answer:s1:t1-r") ?? -2) + 1)
  }

  @Test("S20.2 — an unknown turn draws the first line its span holds, one a turn; finished, stopped and cut off none")
  func oneLineATurn() {
    let unknown = Self.turn("t1", from: Self.at, to: Self.at + 10_000, state: "unknown")
    let two = Self.flow(
      [unknown], [Self.failed("failed:r1:5", at: Self.at + 2_000), Self.failed("failed:r1:6", at: Self.at + 4_000)])
    #expect(Self.failedKeys(two) == ["failed:r1:5@record"])
    for state in ["finished", "stopped", "cut_off"] {
      let closed = Self.turn("t1", from: Self.at, to: Self.at + 10_000, state: state)
      #expect(Self.failedKeys(Self.flow([closed], [Self.failed("failed:r1:5", at: Self.at + 2_000)])).isEmpty, "\(state)")
    }
    // the service says it failed: its own line, once, and the record's is not drawn
    let failed = Self.turn("t1", from: Self.at, to: Self.at + 10_000, state: "failed")
    #expect(
      Self.failedKeys(Self.flow([failed], [Self.failed("failed:r1:5", at: Self.at + 2_000)]))
        == ["failed:s1:t1@history"])
  }

  @Test("S20.2 — where two spans hold the line, the later turn alone owns it")
  func laterTurnOwns() {
    let earlier = Self.turn("t1", from: Self.at, to: Self.at + 10_000, state: "unknown")
    let later = Self.turn("t2", from: Self.at + 8_000, to: Self.at + 20_000, state: "unknown")
    let flow = Self.flow([earlier, later], [Self.failed("failed:r1:5", at: Self.at + 9_000)])
    #expect(Self.failedKeys(flow) == ["failed:r1:5@record"])
    let keys = flow.map(\.key)
    let line = keys.firstIndex(of: "failed:r1:5") ?? -1
    #expect(line > (keys.firstIndex(of: "answer:s1:t2-r") ?? Int.max), "after the later turn's own rows")
    // the later turn reads finished: it owns the line and draws none, and the earlier one does not take it
    let finished = Self.turn("t2", from: Self.at + 8_000, to: Self.at + 20_000, state: "finished")
    #expect(Self.failedKeys(Self.flow([earlier, finished], [Self.failed("failed:r1:5", at: Self.at + 9_000)])).isEmpty)
  }

  @Test("S20.2 — a failed line no span holds stands as an item by its time, unless the turn before it reads failed")
  func unheldIsAnItem() {
    let closed = Self.turn("t1", from: Self.at, to: Self.at + 1_000, state: "finished")
    let late = Self.flow([closed], [Self.failed("failed:r1:7", at: Self.at + 60_000)])
    #expect(Self.failedKeys(late) == ["failed:r1:7@record"])
    // before every turn: after the session's boundary, above the first turn
    let next = Self.turn("t1", from: Self.at + 60_000, to: Self.at + 61_000, state: "finished")
    let early = Self.flow([next], [Self.failed("failed:r1:2", at: Self.at)])
    let keys = early.map(\.key)
    #expect(Self.failedKeys(early) == ["failed:r1:2@record"])
    #expect((keys.firstIndex(of: "failed:r1:2") ?? Int.max) < (keys.firstIndex(of: "answer:s1:t1-r") ?? -1))
    // the turn before it says it failed: the service already says so
    let failed = Self.turn("t1", from: Self.at, to: Self.at + 1_000, state: "failed")
    #expect(
      Self.failedKeys(Self.flow([failed], [Self.failed("failed:r1:7", at: Self.at + 60_000)]))
        == ["failed:s1:t1@history"])
  }
}
