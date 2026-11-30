import Foundation
import Testing

@testable import FieldProduct

/// HR-V7 (2026-11-27; S20.4, S17 item 3, S10.3) — the phone's thread is the Mac's. Each golden is written by field-app's
/// own functions (`packages/field-app/test/chat-thread-goldens.test.ts`) and copied here byte for byte
/// (`pnpm check:ios-fixtures`): its input (the spark, its record by run, which runs the folded reading holds, the
/// turns History's service holds of each session, this window's sends, now, en-US at UTC), what the thread reads of
/// the spark (`entry`), the spine's figures (`spine`), and the thread top to bottom, folded (`flow`) and with the
/// earlier conversations asked for (`opened`). The phone's rules take the same entry and the same reading, built from
/// the raw lines as its reader builds one (`SparkTranscriptReading.of`, folded from `reading.folded` alone), and must
/// say every row the Mac says, word for word. Every golden in the folder is read: a case the writer adds is held here
/// the moment it is mirrored.
///
/// The rules as amended (2026-11-27 and 2026-11-28: S20.1's member prompt, S20.2's failed line and its session, S20.4's
/// cleared line) are held by their goldens (`member-prompt`, `failed-unheld`, `failed-moved`, `cleared-later`) and by
/// cases of their own, below.
@Suite("HR-V7 — the thread's two rules on the phone, held to the Mac's goldens")
struct ChatThreadRulesGoldenTests {
  static let locale = Locale(identifier: "en_US_POSIX")
  static let utc = TimeZone(identifier: "UTC") ?? .gmt

  /// Every case golden in the kit's mirror of the folder, by name (`chat-thread.<case>.golden`).
  static var cases: [String] {
    guard let folder = Bundle.module.url(forResource: "Fixtures/chat-thread", withExtension: nil),
      let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path)
    else { return [] }
    return names.filter { $0.hasPrefix("chat-thread.") && $0.hasSuffix(".golden.json") }
      .map { String($0.dropFirst("chat-thread.".count).dropLast(".golden.json".count)) }.sorted()
  }

  @Test("the folder holds the cases S20.4 names")
  func everyCase() {
    let named: Set = [
      "at-rest", "receipts", "pending", "earlier", "honest", "hello", "thinking", "cleared", "compacted", "unmatched",
      "legacy", "unknown", "same-words", "moved-back", "upgraded", "fresh", "member-prompt", "failed-unheld",
      "failed-moved", "cleared-later",
    ]
    #expect(named.isSubset(of: Set(Self.cases)), "missing: \(named.subtracting(Self.cases).sorted())")
  }

  @Test("each case's spine and rows, folded and opened", arguments: cases)
  func flow(_ name: String) throws {
    let golden = try Self.golden("chat-thread.\(name).golden")
    let input = try #require(golden["input"])
    #expect(input["locale"] == .string("en-US") && input["timeZone"] == .string("UTC"))
    let spark = try Self.spark(try #require(golden["entry"]))
    let pending = try (input["pending"]?.arrayValue ?? []).map(Self.pending)
    let turns = try Self.turns(input["turns"])
    let now = SparkEntries.time(try #require(input["now"]?.stringValue))
    let catchingUp = input["live"]?["catchingUp"]?.boolValue ?? false
    #expect(input["live"]?["working"]?.boolValue == spark.facts.working, "\(name): the entry's work is the live one")
    for (key, whole) in [("flow", false), ("opened", true)] {
      let reading = try Self.reading(try #require(input["reading"]), whole: whole)
      let spine = ChatThreadRules.spine(reading, whole: whole, live: spark.live)
      if !whole {
        let figures: JSONValue = .object([
          "chain": .array(spine.chain.map { .string($0) }), "hidden": .int(Int64(spine.hidden)),
          "pending": .bool(spine.pending),
        ])
        #expect(figures == golden["spine"], "\(name): the spine says \(figures)")
      }
      let facts = ChatThreadRules.facts(spark: spark, reading: reading, spine: spine, pending: pending)
      let flow = ChatThreadRules.flow(
        ChatThreadFlowInput(
          spark: spark, reading: reading, spine: spine, facts: facts, turns: turns, catchingUp: catchingUp, now: now,
          locale: Self.locale, timeZone: Self.utc))
      let said = JSONValue.array(flow.map(Self.json))
      let wanted = try #require(golden[key])
      #expect(said == wanted, "\(name) \(key): the phone says \(Self.differ(said, wanted))")
    }
  }

  @Test("a receipt: every state (none, each known, one unknown) × idle, busy, waiting in its pane, holding an item")
  func receipts() throws {
    let golden = try Self.golden("chat-thread.receipts.golden")
    let entries = try #require(golden["entries"]?.objectValue)
    #expect(Set(entries.keys) == ["idle", "busy", "asks", "held"])
    let sparks = try entries.mapValues(Self.spark)
    let rows = try #require(golden["receipts"]?.arrayValue)
    #expect(rows.count == 4 * 8 * 2)
    for row in rows {
      let name = try #require(row["entry"]?.stringValue)
      let spark = try #require(sparks[name])
      let state = row["state"]?.stringValue
      let last = try #require(row["last"]?.boolValue as Bool?)
      let said = Self.json(ChatFlows.receipt(state, spark.facts, last: last))
      #expect(said == row["receipt"], "\(name), \(state ?? "no state"), last \(last)")
    }
  }

  @Test("the words: a stretch's count less VibeField's own calls, a row's, an outcome's, the thread's lines, the view's")
  func words() throws {
    let golden = try Self.golden("chat-thread-words.golden")
    // S20.6: the phone pins VibeField's own server through this golden
    #expect(golden["ownServer"] == .string(ChatThreadRules.ownServer))
    for each in try #require(golden["runs"]?.arrayValue) {
      guard case .run(let run) = ChatThreadTurn.part(.object(["kind": .string("run"), "run": each["run"] ?? .null]))
      else {
        Issue.record("a stretch does not read: \(each)")
        continue
      }
      let said = ChatThreadRules.usedToolsWords(run).map(JSONValue.string) ?? .null
      #expect(said == each["words"], "\(each["run"] ?? .null)")
    }
    for each in try #require(golden["rows"]?.arrayValue) {
      let entry = try #require(each["entry"])
      let said = ChatThreadRules.rowWords(entry)
      let words = said.map { JSONValue.string($0.words) } ?? .null
      let detail = said?.detail.map(JSONValue.string) ?? .null
      #expect(words == each["words"] ?? .null, "\(entry["body"]?["type"] ?? .null)")
      #expect(detail == each["detail"] ?? .null, "\(entry["body"]?["type"] ?? .null)")
    }
    for each in try #require(golden["outcomes"]?.arrayValue) {
      let state = try #require(each["state"]?.stringValue)
      let said = ChatThreadRules.outcomeWords(state, name: "Vela").map(JSONValue.string) ?? .null
      #expect(said == each["words"], "\(state)")
    }
    let lines = try #require(golden["lines"])
    #expect(lines["compaction"] == .string(ChatFlowWords.compaction("Vela")))
    #expect(lines["catchingUp"] == .string(ChatFlowWords.catchingUp))
    #expect(
      lines["unavailable"]
        == .array([ChatFlowWords.unavailable("Vela"), ChatFlowWords.restarting, ChatFlowWords.tryAgain].map(JSONValue.string)))
    #expect(lines["cleared"] == .string(ChatFlowWords.cleared("Vela", "Nov 26")))
    #expect(lines["notHeld"] == .string(ChatFlowWords.notHeld("Vela")))
    let view = try #require(golden["view"])
    #expect(view["runReading"] == .string(ChatFlowWords.runReading))
    #expect(view["runFailed"] == .string(ChatFlowWords.runFailed))
    #expect(view["runEarlier"] == .string(ChatFlowWords.runEarlier))
    #expect(view["omittedParts"] == .array([1, 3].map { .string(ChatFlowWords.omittedParts($0)) }))
    #expect(view["mediaFailed"] == .string(ChatFlowWords.mediaFailed))
    #expect(view["mediaRetry"] == .string(ChatFlowWords.mediaRetry))
    #expect(view["mediaPlay"] == .string(ChatFlowWords.mediaPlay))
  }

  @Test("HR-V7 (2026-11-30) — History's service with no session held: the phone reads and folds each phase as the Mac")
  func history() throws {
    let golden = try Self.golden("chat-thread-history.golden")
    let unheard = ChatThreadHistory.of(phase: nil)
    #expect(golden["unheard"] == .null && unheard == nil, "nothing heard is never a guess")
    let phases = try #require(golden["phases"]?.arrayValue)
    #expect(phases.count == 8)
    for row in phases {
      let rosettad = try #require(row["rosettad"])
      // the phone's own reader of the status, over the Mac's `rosettad`
      let status = try IndexStatusResult(json: .object(["phase": .string("unknown"), "rosettad": rosettad]))
      let phase = status.daemonPhase ?? "(none)"
      let said: JSONValue =
        switch ChatThreadHistory.of(phase: status.daemonPhase) {
        case nil, .serving?: .null
        case .coming?: .string("coming")
        case .failed?: .string("failed")
        case .resting?: .string("resting")
        }
      #expect(said == row["history"], "\(phase): the phone says \(said)")
    }
  }

  // MARK: - The goldens' input

  static func golden(_ name: String) throws -> JSONValue {
    guard
      let url = Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures/chat-thread")
    else { throw Fixture.FixtureError.missing(name) }
    return try JSONValue.parse(try Data(contentsOf: url))
  }

  /// What the thread reads of a spark, from the golden's `entry` (the Mac's reading of its own entry; the phone's own
  /// reading of its entry is ChatFlowFactsTests' rows, `ChatFlowSpark(entry:)`).
  static func spark(_ json: JSONValue) throws -> ChatThreadSpark {
    func flag(_ key: String) throws -> Bool { try #require(json[key]?.boolValue as Bool?) }
    let word = try #require(json["status"]?.stringValue)
    let status = try #require(SparkStatus(rawValue: word))
    let seed = try #require(json["seed"]?.intValue)
    let name = try #require(json["name"]?.stringValue)
    let facts = ChatFlowSpark(
      name: name, seed: UInt32(seed), status: status, turnedAt: json["turnedAt"]?.stringValue, isNew: try flag("new"),
      awake: try flag("awake"), blocked: try flag("blocked"), waiting: try flag("waiting"), working: try flag("working"))
    return ChatThreadSpark(
      facts: facts, historyClearedAt: json["historyClearedAt"]?.stringValue, live: json["live"]?.stringValue)
  }

  /// The reading as the reader holds it: folded, the lines of `reading.folded`'s runs alone (the reader asks for the
  /// latest conversation's until the earlier ones are asked for); whole, every run's.
  static func reading(_ json: JSONValue, whole: Bool) throws -> SparkTranscriptReading {
    let runs = try (json["runs"]?.arrayValue ?? []).map(SparkTranscriptRun.init(json:))
    var raw = (json["raw"]?.objectValue ?? [:]).mapValues { $0.arrayValue ?? [] }
    if !whole {
      let folded = Set(try #require(json["folded"]?.arrayValue).compactMap(\.stringValue))
      raw = raw.filter { folded.contains($0.key) }
    }
    return .of(runs: runs, raw: raw, dropped: Int(json["dropped"]?.intValue ?? 0), whole: whole)
  }

  static func pending(_ json: JSONValue) throws -> ChatPendingSay {
    ChatPendingSay(
      requestId: try #require(json["requestId"]?.stringValue), text: try #require(json["text"]?.stringValue),
      chips: try (json["chips"]?.arrayValue ?? []).map(SparkTranscriptChip.init(json:)),
      at: try #require(json["at"]?.stringValue), state: json["state"]?.stringValue)
  }

  static func turns(_ json: JSONValue?) throws -> [String: [ChatThreadTurn]] {
    try (json?.objectValue ?? [:]).mapValues { try ($0.arrayValue ?? []).map(ChatThreadTurn.init(json:)) }
  }

  // MARK: - The flow as the Mac's JSON

  static func json(_ item: ChatThreadFlowItem) -> JSONValue {
    func ordinal(_ value: Double) -> JSONValue {
      value.rounded() == value && abs(value) < 1e15 ? .int(Int64(value)) : .double(value)
    }
    var fields: [String: JSONValue] = ["key": .string(item.key)]
    switch item {
    case .earlier(_, let count, let words):
      fields["kind"] = .string("earlier")
      fields["count"] = .int(Int64(count))
      fields["words"] = .string(words)
    case .honest(_, let which, let words):
      fields["kind"] = .string("honest")
      fields["which"] = .string(which.rawValue)
      fields["words"] = .string(words)
    case .cleared(_, let words):
      fields["kind"] = .string("cleared")
      fields["words"] = .string(words)
    case .hello(_, let seed, let status, let words, let starters):
      fields["kind"] = .string("hello")
      fields["face"] = .object(["seed": .int(Int64(seed)), "status": .string(status.rawValue)])
      fields["words"] = .string(words)
      fields["starters"] = .array(
        starters.map { .object(["glyph": .string($0.glyph.rawValue), "words": .string($0.words)]) })
    case .conversation(_, let words):
      fields["kind"] = .string("conversation")
      fields["words"] = .string(words)
    case .day(_, let words):
      fields["kind"] = .string("day")
      fields["words"] = .string(words)
    case .prompt(_, let session, let turn, let text, let say, let chips, let receipt):
      fields["kind"] = .string("prompt")
      fields["session"] = .string(session)
      fields["turn"] = .string(turn)
      fields["text"] = .string(text)
      fields["say"] = say.map(JSONValue.string) ?? .null
      fields["chips"] = .array(chips.map(\.json))
      fields["receipt"] = json(receipt)
    case .omitted(_, let session, let turn, let count, let words, let lead):
      fields["kind"] = .string("omitted")
      fields["session"] = .string(session)
      fields["turn"] = .string(turn)
      fields["count"] = .int(Int64(count))
      fields["words"] = .string(words)
      fields["lead"] = .bool(lead)
    case .answer(_, let session, let turn, let row, let lead):
      fields["kind"] = .string("answer")
      fields["session"] = .string(session)
      fields["turn"] = .string(turn)
      fields["row"] = .string(row)
      fields["lead"] = .bool(lead)
    case .run(_, let session, let turn, let words, let first, let last, let media, let lead):
      fields["kind"] = .string("run")
      fields["session"] = .string(session)
      fields["turn"] = .string(turn)
      fields["words"] = words.map(JSONValue.string) ?? .null
      fields["first"] = ordinal(first)
      fields["last"] = ordinal(last)
      fields["media"] = .int(Int64(media))
      fields["lead"] = .bool(lead)
    case .compaction(_, let session, let turn, let words, let lead):
      fields["kind"] = .string("compaction")
      fields["session"] = .string(session)
      fields["turn"] = .string(turn)
      fields["words"] = .string(words)
      fields["lead"] = .bool(lead)
    case .failed(_, let from, let words):
      fields["kind"] = .string("failed")
      fields["from"] = .string(from.rawValue)
      fields["words"] = .string(words)
    case .say(_, let text, let chips, let receipt):
      fields["kind"] = .string("say")
      fields["text"] = .string(text)
      fields["chips"] = .array(chips.map(\.json))
      fields["receipt"] = json(receipt)
    case .act(_, let what, let words, let crew, let lead):
      fields["kind"] = .string("act")
      fields["what"] = .string(what)
      fields["words"] = .string(words)
      fields["crew"] = crew.map(JSONValue.string) ?? .null
      fields["lead"] = .bool(lead)
    case .thinking(_, let words, let lead):
      fields["kind"] = .string("thinking")
      fields["words"] = .string(words)
      fields["lead"] = .bool(lead)
    case .catchingUp(_, let words):
      fields["kind"] = .string("catching-up")
      fields["words"] = .string(words)
    case .unavailable(_, let line, let under, let resting):
      // the model's, never the flow's: no flow golden holds it (the Mac draws it outside `threadFlowOf`)
      fields["kind"] = .string("unavailable")
      fields["line"] = .string(line)
      fields["under"] = under.map(JSONValue.string) ?? .null
      fields["resting"] = .bool(resting)
    }
    return .object(fields)
  }

  /// A receipt as the thread's data says it: its words, and whether it is said in the attention ink.
  static func json(_ receipt: ChatReceipt?) -> JSONValue {
    guard let receipt else { return .null }
    return .object(["words": .string(receipt.words), "attention": .bool(receipt.attention)])
  }

  /// Where two flows first part, for the failure's words.
  static func differ(_ said: JSONValue, _ wanted: JSONValue) -> String {
    let a = said.arrayValue ?? []
    let b = wanted.arrayValue ?? []
    for index in 0..<min(a.count, b.count) where a[index] != b[index] {
      return "item \(index): \(a[index]) where the Mac says \(b[index])"
    }
    return "\(a.count) items where the Mac says \(b.count)"
  }
}

/// HR-V7 (2026-11-27 and 2026-11-28; S20.1, S20.2 and S20.4 as amended) — the rules' amended halves, each by a case of
/// its own beside the Mac's goldens for them (`member-prompt`, `failed-unheld`, `failed-moved`, `cleared-later`).
@Suite("HR-V7 — the two rules as amended: a member prompt, the record's failed line, the cleared line")
struct ChatThreadRulesAmendedTests {
  static let at: Int64 = 1_795_600_000_000

  static func spark(working: Bool = false, clearedAt: String? = nil) -> ChatThreadSpark {
    ChatThreadSpark(
      facts: ChatFlowSpark(
        name: "Vela", seed: 7, status: .ready, turnedAt: "2026-11-02T09:05:00.000Z", isNew: false, awake: true,
        blocked: false, waiting: false, working: working),
      historyClearedAt: clearedAt, live: nil)
  }

  static func say(_ key: String, _ text: String, at: Int64) -> ChatThreadSay {
    ChatThreadSay(
      key: key, at: at, text: text, chips: [], state: "delivered", deliveredAt: nil, anchor: at, receipt: nil,
      pending: false)
  }

  /// A record failed line of the one session the flow reads, or of the session named (nil: written before its run
  /// named one).
  static func failed(_ key: String, at: Int64, session: String? = "s1") -> ChatThreadFact {
    .failed(ChatThreadFailedLine(key: key, at: at, words: ChatFlowWords.failed("Vela"), session: session))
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
    return flow(conversations: [conversation], turns: ["s1": turns], facts)
  }

  /// The flow over the given conversations (oldest first), folded: the chain is the latest one's sessions, and each
  /// earlier one is hidden.
  static func flow(
    conversations: [ChatThreadConversation], turns: [String: [ChatThreadTurn]], _ facts: [ChatThreadFact],
    of shown: ChatThreadSpark? = nil, now: Int64? = nil
  ) -> [ChatThreadFlowItem] {
    let latest = conversations.last
    let chain = latest?.sessions ?? []
    var conversationOf: [String: ChatThreadConversation] = [:]
    for session in chain { conversationOf[session] = latest }
    let spine = ChatThreadSpine(
      conversations: conversations, chain: chain, runs: latest?.runs ?? [], conversationOf: conversationOf,
      hidden: max(0, conversations.count - 1), pending: false)
    let reading = SparkTranscriptReading.ready(
      runs: conversations.flatMap(\.runs).map {
        SparkTranscriptRun(runtimeRunId: $0, startedAt: "2026-11-27T10:00:00.000Z", fresh: true)
      },
      lines: [:], dropped: 0, whole: false)
    return ChatThreadRules.flow(
      ChatThreadFlowInput(
        spark: shown ?? spark(), reading: reading, spine: spine, facts: facts, turns: turns,
        now: now ?? at + 60_000, locale: Locale(identifier: "en_US_POSIX"),
        timeZone: TimeZone(identifier: "UTC") ?? .gmt))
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

  @Test("S20.2 (2026-11-28) — a failed line is held only by a turn of its own session: A's open turn never takes B's")
  func failedLineKeepsItsSession() {
    // a run that went A then B: A's newest turn reads open for good, B's two turns are finished
    let conversation = ChatThreadConversation(
      index: 0, runs: ["r1"], sessions: ["sA", "sB"], startedAt: "", unbound: [], read: true)
    let turns = [
      "sA": [Self.turn("tA", from: Self.at, to: Self.at + 1_000, state: "open")],
      "sB": [
        Self.turn("tB1", from: Self.at + 10_000, to: Self.at + 20_000, state: "finished"),
        Self.turn("tB2", from: Self.at + 200_000, to: Self.at + 210_000, state: "finished"),
      ],
    ]
    let moved = Self.flow(
      conversations: [conversation], turns: turns, [Self.failed("failed:r1:9", at: Self.at + 120_000, session: "sB")],
      now: Self.at + 300_000)
    #expect(Self.failedKeys(moved) == ["failed:r1:9@record"])
    let keys = moved.map(\.key)
    let line = keys.firstIndex(of: "failed:r1:9") ?? -1
    // an item by its time, between B's two turns: not after A's turn
    #expect(line > (keys.firstIndex(of: "answer:sB:tB1-r") ?? Int.max), "after B's first turn")
    #expect(line < (keys.firstIndex(of: "answer:sB:tB2-r") ?? -1), "before B's second turn")
    // a line written before its run named a session is judged by its time alone: A's open turn holds it
    let unnamed = Self.flow(
      conversations: [conversation], turns: turns, [Self.failed("failed:r1:3", at: Self.at + 120_000, session: nil)],
      now: Self.at + 300_000)
    let unnamedKeys = unnamed.map(\.key)
    #expect(Self.failedKeys(unnamed) == ["failed:r1:3@record"])
    #expect(
      unnamedKeys.firstIndex(of: "failed:r1:3") == (unnamedKeys.firstIndex(of: "answer:sA:tA-r") ?? -2) + 1,
      "right after A's turn")
  }

  @Test("S20.4 (2026-11-28) — the cleared line leaves once a conversation other than the latest began after the clear")
  func clearedLineLeaves() {
    let time = SparkEntries.time
    let clearedAt = "2026-11-27T09:00:00.000Z"
    let shown = Self.spark(clearedAt: clearedAt)
    let now = time("2026-11-27T12:00:00.000Z")
    func conversation(_ index: Int, _ session: String, startedAt: String) -> ChatThreadConversation {
      ChatThreadConversation(
        index: index, runs: ["r\(index + 1)"], sessions: [session], startedAt: startedAt, unbound: [],
        read: index > 0)
    }
    func cleared(_ flow: [ChatThreadFlowItem]) -> Bool { flow.contains { $0.key == "cleared" } }
    let replied = Self.turn(
      "t1", from: time("2026-11-27T10:00:00.000Z"), to: time("2026-11-27T10:01:00.000Z"), state: "finished")
    let quiet = ChatThreadTurn(
      key: "t2", firstAt: time("2026-11-27T11:00:00.000Z"), lastAt: nil, prompt: nil, parts: [], state: "open")
    let first = conversation(0, "s1", startedAt: "2026-11-27T10:00:00.000Z")
    let second = conversation(1, "s2", startedAt: "2026-11-27T11:00:00.000Z")
    // (a) two conversations after the clear, folded, the later one live with no reply: the line is gone
    #expect(
      !cleared(Self.flow(conversations: [first, second], turns: ["s1": [replied], "s2": [quiet]], [], of: shown, now: now)))
    // the first conversation after the clear, before its first reply: the line stands
    let alone = ChatThreadConversation(
      index: 0, runs: ["r1"], sessions: ["s2"], startedAt: "2026-11-27T11:00:00.000Z", unbound: [], read: true)
    #expect(cleared(Self.flow(conversations: [alone], turns: ["s2": [quiet]], [], of: shown, now: now)))
    // (b) and once it holds a reply after the clear, it is gone
    #expect(!cleared(Self.flow(conversations: [alone], turns: ["s2": [replied]], [], of: shown, now: now)))
    // an earlier conversation that began before the clear keeps the line while the latest holds no reply
    let before = conversation(0, "s1", startedAt: "2026-11-27T08:00:00.000Z")
    #expect(cleared(Self.flow(conversations: [before, second], turns: ["s2": [quiet]], [], of: shown, now: now)))
  }
}
