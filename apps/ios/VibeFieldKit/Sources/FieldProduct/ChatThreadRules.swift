import Foundation

// HR-V7 (2026-11-27; S20, S17 item 3, S10.3; DESIGN.md §8 "Chat's thread") — THE THREAD'S TWO RULES, ON THE PHONE.
// Chat's thread reads the agent's own conversation from History's service, by its turns, and places VibeField's own
// facts in it, which no agent's file holds: your words as Chat sent them (a say), with their chips and their receipt;
// a wake, an answer, a notify and a crew's start (an act); and a turn that failed (the record's `turn` line with edge
// `failed`). This file is the Mac's `thread-spine.ts` (`threadSpineOf`), `thread-facts.ts` (`threadFactsOf`,
// `ownPromptOf`, `threadFlowOf`) and `thread-words.ts` (the run's count, a row's words), with the shared view's own
// placement (rosetta's `conversationRowsOf` and `conversationLeads`, S10.3, which the phone copies), ported line for
// line and held to the goldens field-app writes (`packages/field-app/test/fixtures/chat-thread/`,
// ChatThreadRulesGoldenTests). Pure: no clock, no IO.
//
// THE TWO RULES (S20.1, S20.2, as amended on 2026-11-27 and 2026-11-28):
// - A turn's prompt is VibeField's when its words equal a say's (a paste's wrapper taken off, every run of whitespace
//   one space, trimmed) and it began within two minutes of the say's delivery, else of the say's own time. A prompt
//   History keeps as a member (its text over 32 KiB) is held here only as its preview: a say matches it when the
//   say's words BEGIN WITH the preview's, the preview's last character dropped first (it may be cut). Pairs are taken
//   nearest first, a tie going to the older prompt; a say matches one prompt, a prompt one say. No prompt id is used.
// - A say not matched, and an act, stand as items by their time (S10.3). The record's failed line belongs to the turn
//   of its own session whose span holds its time (a line written before its run named a session: any turn's, by
//   time; the later turn where two spans do; amended 2026-11-28), and is drawn after it only while that turn reads
//   `unknown` or `open` (an agent whose ends History's service does not record; an `open` turn is its session's
//   newest, its span unbounded), one line a turn; when the service says the turn failed, its outcome draws the line
//   once. A failed line no span holds stands as an item by its time, unless the turn before it reads `failed`.
// - The cleared line (HR-D30, amended 2026-11-28) stands only while no conversation other than the latest began at or
//   after the clear, and the latest holds no reply at or after it.
//
// THE SPINE (S17 item 3, amended 2026-11-27): every conversation of the record stays, each saying whether it is read
// (`ChatSpineConversation.read`); `hidden` counts, of the earlier conversations not shown, each one not read, and of
// those read each that names a session it owns; the not-held line is judged over read conversations only.
//
// The view (HR-V7, vfp-6b) holds no rule of its own: it draws the rows `flow` writes.

// MARK: - What the rules read of a spark

/// What the thread reads of a spark: the fold's facts (`ChatFlowSpark`), when its spark history was last cleared (S16
/// item 9, ISO), and its own run alive now, if any.
public struct ChatThreadSpark: Sendable, Equatable {
  public let facts: ChatFlowSpark
  public let historyClearedAt: String?
  /// its own run, when it is alive now (the board row's)
  public let live: String?

  public init(facts: ChatFlowSpark, historyClearedAt: String?, live: String?) {
    self.facts = facts
    self.historyClearedAt = historyClearedAt
    self.live = live
  }

  public var name: String { facts.name }
}

// MARK: - A turn, as the rules read it (S7.2)

/// One turn of a session as History's service gives it (S7.2's `ConversationTurn`), read tolerantly: only what the
/// rules and the view's rows need. Times are epoch ms; an ordinal is rosetta's number.
public struct ChatThreadTurn: Sendable, Equatable {
  /// A turn's prompt: its row's time, its words (a stored member's preview, until the whole is read), whether those
  /// words are a member's preview.
  public struct Prompt: Sendable, Equatable {
    public let at: Int64?
    public let text: String
    public let preview: Bool

    public init(at: Int64?, text: String, preview: Bool = false) {
      self.at = at
      self.text = text
      self.preview = preview
    }
  }

  /// One server's calls in a stretch (rosetta's `McpCalls`).
  public struct Calls: Sendable, Equatable {
    public let server: String
    public let calls: Int64

    public init(server: String, calls: Int64) {
      self.server = server
      self.calls = calls
    }
  }

  /// A stretch of the agent's steps between replies (rosetta's `TurnRun`).
  public struct Run: Sendable, Equatable {
    public let first: Double
    public let last: Double
    public let tools: Int64
    public let mcp: [Calls]
    /// its pictures and videos, and those not sent
    public let media: Int
    public let mediaOmitted: Int

    public init(first: Double, last: Double, tools: Int64, mcp: [Calls], media: Int, mediaOmitted: Int) {
      self.first = first
      self.last = last
      self.tools = tools
      self.mcp = mcp
      self.media = media
      self.mediaOmitted = mediaOmitted
    }
  }

  /// A part of the turn, in order. A kind this build does not know is `other`, passed over as the view passes it.
  public enum Part: Sendable, Equatable {
    case reply(row: String, at: Int64?)
    case run(Run)
    case compaction(row: String)
    /// a question or an ask for a permission inside the turn: the thread draws no line for it
    case request
    case other(kind: String)

    var known: Bool {
      if case .other = self { return false }
      return true
    }
  }

  public let key: String
  public let firstAt: Int64?
  public let lastAt: Int64?
  public let prompt: Prompt?
  public let parts: [Part]
  public let partsOmitted: Int
  /// how it ended, as History's service says (OPEN)
  public let state: String

  public init(
    key: String, firstAt: Int64?, lastAt: Int64?, prompt: Prompt?, parts: [Part], partsOmitted: Int = 0,
    state: String
  ) {
    self.key = key
    self.firstAt = firstAt
    self.lastAt = lastAt
    self.prompt = prompt
    self.parts = parts
    self.partsOmitted = partsOmitted
    self.state = state
  }

  /// A turn from S7.2's JSON, tolerantly: a field this build does not read is passed over, a part of a kind it does
  /// not know is `other`. Only a turn with no `key` is refused.
  public init(json: JSONValue) throws {
    guard let key = json["key"]?.stringValue, !key.isEmpty else {
      throw WireDecodeError(shape: "ConversationTurn", reason: "`key` is missing")
    }
    self.key = key
    firstAt = json["first_at"]?.intValue
    lastAt = json["last_at"]?.intValue
    if let row = json["prompt"], row.objectValue != nil {
      var text = ""
      var preview = false
      // a user's words: inline, or a stored member's preview; any other kind of text reads as no words
      if row["body"]?["type"]?.stringValue == "user", let words = row["body"]?["text"] {
        switch words["type"]?.stringValue {
        case "inline":
          text = words["text"]?.stringValue ?? ""
        case "member":
          text = words["preview"]?.stringValue ?? ""
          preview = true
        default:
          break
        }
      }
      prompt = Prompt(at: row["at"]?.intValue, text: text, preview: preview)
    } else {
      prompt = nil
    }
    parts = (json["parts"]?.arrayValue ?? []).map(Self.part)
    partsOmitted = Int(json["parts_omitted"]?.intValue ?? 0)
    state = json["outcome"]?["state"]?.stringValue ?? "unknown"
  }

  static func part(_ json: JSONValue) -> Part {
    let kind = json["kind"]?.stringValue ?? ""
    switch kind {
    case "reply":
      guard let row = json["row"]?["timeline_id"]?.stringValue else { return .other(kind: kind) }
      return .reply(row: row, at: json["row"]?["at"]?.intValue)
    case "run":
      guard let run = json["run"], run.objectValue != nil else { return .other(kind: kind) }
      let mcp = (run["mcp"]?.arrayValue ?? []).compactMap { each -> Calls? in
        guard let server = each["server"]?.stringValue else { return nil }
        return Calls(server: server, calls: each["calls"]?.intValue ?? 0)
      }
      return .run(
        Run(
          first: run["first_ordinal"]?.doubleValue ?? 0, last: run["last_ordinal"]?.doubleValue ?? 0,
          tools: run["tools"]?.intValue ?? 0, mcp: mcp, media: run["media"]?.arrayValue?.count ?? 0,
          mediaOmitted: Int(run["media_omitted"]?.intValue ?? 0)))
    case "compaction":
      guard let row = json["row"]?["timeline_id"]?.stringValue else { return .other(kind: kind) }
      return .compaction(row: row)
    case "request":
      return .request
    default:
      return .other(kind: kind)
    }
  }

  /// Its parts this build knows, as the shared view draws them.
  public var knownParts: [Part] { parts.filter(\.known) }
}

// MARK: - The spine (S17 item 3)

/// One conversation of the spark, as the spine names it (the Mac's `ThreadConversation`).
public struct ChatThreadConversation: Sendable, Equatable {
  /// its place among the spark's conversations, oldest first
  public let index: Int
  public let runs: [String]
  public let sessions: [String]
  public let startedAt: String
  public let unbound: [String]
  public let read: Bool
}

/// What the thread reads, by the spine (the Mac's `ThreadSpine`).
public struct ChatThreadSpine: Sendable, Equatable {
  /// every conversation of the spark, oldest first
  public let conversations: [ChatThreadConversation]
  /// the sessions the thread reads now, oldest first: the latest conversation's, or every conversation's once the
  /// earlier ones are asked for; a session two conversations name stands in the later one alone
  public let chain: [String]
  /// the runs of the conversations shown, oldest first
  public let runs: [String]
  /// each session of the chain: the conversation it stands in
  public let conversationOf: [String: ChatThreadConversation]
  /// the earlier conversations not shown that "Earlier conversations (N)" counts
  public let hidden: Int
  /// the live run is shown and its lines name no session yet
  public let pending: Bool

  public static let empty = ChatThreadSpine(
    conversations: [], chain: [], runs: [], conversationOf: [:], hidden: 0, pending: false)
}

// MARK: - VibeField's facts (S20.2)

/// Your words as Chat sent them: a `you` line from Chat, or this phone's send the record does not show yet.
public struct ChatThreadSay: Sendable, Equatable {
  public let key: String
  public let at: Int64
  public let text: String
  public let chips: [SparkTranscriptChip]
  /// the receipt's state: the record's latest outcome for its input, else the state it was queued with
  public let state: String?
  /// when it was delivered (epoch ms), by its `delivered` outcome
  public let deliveredAt: Int64?
  /// the time a prompt is matched against (S20.1): its delivery, else its own time
  public let anchor: Int64
  public let receipt: ChatReceipt?
  /// this phone's send, not yet in the record
  public let pending: Bool
}

/// VibeField's own act: a wake that told it something, an answer you gave, a notify, a crew's start.
public struct ChatThreadAct: Sendable, Equatable {
  public let key: String
  public let at: Int64
  public let what: String
  public let words: String
  /// a crew's line names its crew: a later line of it replaces its words where it first stood
  public let crew: String?
}

/// A turn the record says failed (item 230). Drawn in the honest lines' look, with no face: placed as an item it leads
/// nothing.
public struct ChatThreadFailedLine: Sendable, Equatable {
  public let key: String
  public let at: Int64
  public let words: String
  /// the session its run held when the record wrote it (the run's last `session` line before it), else nil (S20.2)
  public let session: String?

  public init(key: String, at: Int64, words: String, session: String? = nil) {
    self.key = key
    self.at = at
    self.words = words
    self.session = session
  }
}

/// One of VibeField's facts, in its record's order.
public enum ChatThreadFact: Sendable, Equatable {
  case say(ChatThreadSay)
  case act(ChatThreadAct)
  case failed(ChatThreadFailedLine)

  public var key: String {
    switch self {
    case .say(let say): say.key
    case .act(let act): act.key
    case .failed(let failed): failed.key
    }
  }

  public var at: Int64 {
    switch self {
    case .say(let say): say.at
    case .act(let act): act.at
    case .failed(let failed): failed.at
    }
  }

  /// whose it is, for the agent's lead: a say is yours, an act the agent's, a failed line no one's
  var side: ChatThreadRules.Side {
    switch self {
    case .say: .person
    case .act: .agent
    case .failed: .none
    }
  }
}

/// A turn's prompt as the rule reads it: the row's key (`t:<session>:<turn>`), its words, when it began, and whether
/// the words are a member's preview.
public struct ChatThreadPrompt: Sendable, Equatable {
  public let key: String
  public let text: String
  public let at: Int64?
  public let preview: Bool

  public init(key: String, text: String, at: Int64?, preview: Bool = false) {
    self.key = key
    self.text = text
    self.at = at
    self.preview = preview
  }
}

// MARK: - The flow (S20.4's `flow`)

/// One row of the thread as it is drawn, top to bottom (the Mac's `ThreadFlowItem`).
public enum ChatThreadFlowItem: Sendable, Equatable, Identifiable {
  public enum Honest: String, Sendable, Equatable {
    case dropped
    case notHeld = "not-held"
  }

  /// who said a turn failed: History's service, or the record while the service said nothing
  public enum FailedFrom: String, Sendable, Equatable {
    case history, record
  }

  case earlier(key: String, count: Int, words: String)
  case honest(key: String, which: Honest, words: String)
  case cleared(key: String, words: String)
  case hello(key: String, seed: UInt32, status: SparkStatus, words: String, starters: [ChatStarter])
  case conversation(key: String, words: String)
  case day(key: String, words: String)
  /// a turn's prompt: `say` is the say it is (S20.1), else nil (words typed in the terminal, the view's own bubble)
  case prompt(
    key: String, session: String, turn: String, text: String, say: String?, chips: [SparkTranscriptChip],
    receipt: ChatReceipt?)
  case omitted(key: String, session: String, turn: String, count: Int, words: String, lead: Bool)
  case answer(key: String, session: String, turn: String, row: String, lead: Bool)
  /// a stretch's line: `words` nil hides it (no tool left to count)
  case run(
    key: String, session: String, turn: String, words: String?, first: Double, last: Double, media: Int, lead: Bool)
  case compaction(key: String, session: String, turn: String, words: String, lead: Bool)
  case failed(key: String, from: FailedFrom, words: String)
  case say(key: String, text: String, chips: [SparkTranscriptChip], receipt: ChatReceipt?)
  case act(key: String, what: String, words: String, crew: String?, lead: Bool)
  case thinking(key: String, words: String, lead: Bool)
  case catchingUp(key: String, words: String)
  /// HR-V7 (2026-11-30) — no session of the spark held and History's service on the keeping desktop not serving: the
  /// thread's Not available state in the flow, after its own rows and before Thinking… (the model's, never the
  /// flow's: `ChatThreadModels.model`). `under` is nil for a service that is not coming back by itself, whose mark rests
  case unavailable(key: String, line: String, under: String?, resting: Bool)

  public var id: String { key }

  public var key: String {
    switch self {
    case .earlier(let key, _, _), .honest(let key, _, _), .cleared(let key, _), .hello(let key, _, _, _, _),
      .conversation(let key, _), .day(let key, _), .prompt(let key, _, _, _, _, _, _),
      .omitted(let key, _, _, _, _, _), .answer(let key, _, _, _, _), .run(let key, _, _, _, _, _, _, _),
      .compaction(let key, _, _, _, _), .failed(let key, _, _), .say(let key, _, _, _), .act(let key, _, _, _, _),
      .thinking(let key, _, _), .catchingUp(let key, _), .unavailable(let key, _, _, _):
      key
    }
  }
}

/// What the flow is made from (the Mac's `ThreadFlowInput`).
public struct ChatThreadFlowInput: Sendable {
  public let spark: ChatThreadSpark
  public let reading: SparkTranscriptReading
  public let spine: ChatThreadSpine
  public let facts: [ChatThreadFact]
  /// each session's turns as the thread holds them, oldest first
  public let turns: [String: [ChatThreadTurn]]
  /// the thread keeps what it holds while History's service reads again (HR-D5)
  public let catchingUp: Bool
  /// the phone's clock, epoch ms, for the day lines
  public let now: Int64
  public let locale: Locale
  public let timeZone: TimeZone
  /// the hello's starters; absent, the ruled ones
  public let starters: [ChatStarter]?

  public init(
    spark: ChatThreadSpark, reading: SparkTranscriptReading, spine: ChatThreadSpine, facts: [ChatThreadFact],
    turns: [String: [ChatThreadTurn]], catchingUp: Bool = false, now: Int64, locale: Locale, timeZone: TimeZone,
    starters: [ChatStarter]? = nil
  ) {
    self.spark = spark
    self.reading = reading
    self.spine = spine
    self.facts = facts
    self.turns = turns
    self.catchingUp = catchingUp
    self.now = now
    self.locale = locale
    self.timeZone = timeZone
    self.starters = starters
  }
}

public enum ChatThreadRules {
  /// How near a prompt's time must be to a say's for the two to be one (S20.1).
  public static let promptMatchMs: Int64 = 120_000
  /// How long after a closed turn's last activity the record's failed line is still that turn's.
  public static let failedLineGraceMs: Int64 = 5_000
  /// VibeField's own MCP server (`VIBEFIELD_MCP_SERVER`, the app's id; S19.4): its calls are left out of a stretch's
  /// count. The thread's words golden pins it (`ownServer`, S20.6).
  public static let ownServer = "vibefield"

  // MARK: The spine

  /// The spine of the spark's record (`threadSpineOf`). `whole`: the earlier conversations were asked for. `live`: the
  /// spark's own run that is alive now, if any.
  public static func spine(_ reading: SparkTranscriptReading, whole: Bool, live: String?) -> ChatThreadSpine {
    guard case .ready(let runs, let lines, _, let readWhole) = reading else { return .empty }
    let conversations = SparkTranscriptReading.spine(of: runs, lines: lines, whole: readWhole).enumerated().map {
      index, each in
      ChatThreadConversation(
        index: index, runs: each.runs, sessions: each.sessions, startedAt: each.startedAt, unbound: each.unbound,
        read: each.read)
    }
    // a session two conversations name stands in the later one alone (the last occurrence, across conversations)
    var owner: [String: Int] = [:]
    for conversation in conversations {
      for session in conversation.sessions { owner[session] = conversation.index }
    }
    let latest = conversations.count - 1
    let shownFrom = whole ? 0 : max(0, latest)
    let shown = Array(conversations.dropFirst(shownFrom))
    var chain: [String] = []
    var of: [String: ChatThreadConversation] = [:]
    for conversation in shown {
      for session in conversation.sessions where owner[session] == conversation.index {
        chain.append(session)
        of[session] = conversation
      }
    }
    // folded, an earlier conversation not read is counted, and of those read only one that names a session it owns
    let hidden = conversations.prefix(shownFrom).filter { conversation in
      !conversation.read || conversation.sessions.contains { owner[$0] == conversation.index }
    }.count
    let shownRuns = shown.flatMap(\.runs)
    let pending = live.map { live in shown.contains { $0.unbound.contains(live) } } ?? false
    return ChatThreadSpine(
      conversations: conversations, chain: chain, runs: shownRuns, conversationOf: of, hidden: hidden,
      pending: pending)
  }

  // MARK: The facts

  /// VibeField's facts of the conversations the spine shows, conversation by conversation, each in its record's order;
  /// this phone's own sends after the latest's. Under each conversation's last say its receipt may say Delivered
  /// (`threadFactsOf`).
  public static func facts(
    spark: ChatThreadSpark, reading: SparkTranscriptReading, spine: ChatThreadSpine, pending: [ChatPendingSay] = []
  ) -> [ChatThreadFact] {
    guard case .ready(let runs, let lines, _, _) = reading else { return [] }
    let name = spark.name
    // the record's latest outcome for each input, and when it was delivered
    var outcomes: [String: String] = [:]
    var delivered: [String: Int64] = [:]
    for run in runs {
      for line in lines[run.runtimeRunId] ?? [] {
        guard case .outcome(let of, let state, _) = line.body else { continue }
        outcomes[of] = state
        if state == "delivered" { delivered[of] = SparkEntries.time(line.at) }
      }
    }
    let shown = Set(spine.runs)
    var conversations = spine.conversations.filter { $0.runs.contains(where: shown.contains) }
    // a spark whose record holds no run yet (a new spark's first send): this phone's sends stand alone
    if conversations.isEmpty {
      conversations = [
        ChatThreadConversation(index: 0, runs: [], sessions: [], startedAt: "", unbound: [], read: false)
      ]
    }
    let said = ChatFlows.saidRequests(reading)
    var out: [ChatThreadFact] = []
    for (place, conversation) in conversations.enumerated() {
      var facts: [ChatThreadFact] = []
      var crews: [String: Int] = [:]
      for run in conversation.runs {
        // the session the run holds as its lines go (S17): a failed line is its session's (S20.2)
        var session: String?
        for line in lines[run] ?? [] {
          let at = SparkEntries.time(line.at)
          switch line.body {
          case .session(let id):
            session = id
          case .you(let you):
            // words typed into the terminal are never drawn from the record (S20.1)
            if you.via == "terminal" { break }
            let deliveredAt = you.input.flatMap { delivered[$0] }
            let state = you.input.flatMap { outcomes[$0] } ?? you.state
            facts.append(
              .say(
                ChatThreadSay(
                  key: "say:\(run):\(line.seq)", at: at, text: you.text, chips: you.chips ?? [], state: state,
                  deliveredAt: deliveredAt, anchor: deliveredAt ?? at, receipt: nil, pending: false)))
          case .act(let what, let text, let crewId):
            let crew = what == "crew" ? crewId : nil
            let act = ChatThreadAct(
              key: crew.map { "act:crew:\($0)" } ?? "act:\(run):\(line.seq)", at: at, what: what,
              words: ChatFlowWords.act(what, text, name), crew: crew)
            // a crew's later line says its latest words where it first stood
            if let crew, let held = crews[crew] {
              let was = facts[held].at
              facts[held] = .act(
                ChatThreadAct(key: act.key, at: was, what: act.what, words: act.words, crew: act.crew))
            } else {
              if let crew { crews[crew] = facts.count }
              facts.append(.act(act))
            }
          case .turn(let edge, _):
            if edge == "failed" {
              facts.append(
                .failed(
                  ChatThreadFailedLine(
                    key: "failed:\(run):\(line.seq)", at: at, words: ChatFlowWords.failed(name), session: session)))
            }
          default:
            break
          }
        }
      }
      // this phone's sends the record does not show yet stand in the latest conversation
      if place == conversations.count - 1 {
        for send in pending where !said.contains(send.requestId) {
          let at = SparkEntries.time(send.at)
          facts.append(
            .say(
              ChatThreadSay(
                key: "pending:\(send.requestId)", at: at, text: send.text, chips: send.chips, state: send.state,
                deliveredAt: nil, anchor: at, receipt: nil, pending: true)))
        }
      }
      let last = facts.last(where: { if case .say = $0 { return true } else { return false } })?.key
      for fact in facts {
        guard case .say(let say) = fact else {
          out.append(fact)
          continue
        }
        let receipt = ChatFlows.receipt(say.state, spark.facts, last: say.key == last)
        out.append(
          .say(
            ChatThreadSay(
              key: say.key, at: say.at, text: say.text, chips: say.chips, state: say.state,
              deliveredAt: say.deliveredAt, anchor: say.anchor, receipt: receipt, pending: say.pending)))
      }
    }
    return out
  }

  /// The says among the facts.
  public static func says(_ facts: [ChatThreadFact]) -> [ChatThreadSay] {
    facts.compactMap { if case .say(let say) = $0 { return say } else { return nil } }
  }

  // MARK: The prompt rule (S20.1)

  // Spark QA F3 (2026-11-25), the wrapper fieldd and the Mac read: Claude Code hands a long paste to its turn inside a
  // wrapper of its own; the words are read out of a wrapper that holds the WHOLE prompt, and of no other.
  private static let pasteWrapper =
    #"^\s*<pasted_content id="([^"\n]*)">\r?\n([\s\S]*?)\r?\n</pasted_content(?: id="\1")?>\s*$"#

  /// Words as the prompt rule compares them (S20.1): a whole-prompt paste wrapper taken off, every run of whitespace
  /// one space, trimmed (`promptWords`).
  public static func promptWords(_ text: String) -> String {
    var words = text
    if let wrapper = try? NSRegularExpression(pattern: pasteWrapper),
      let match = wrapper.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
      let inner = Range(match.range(at: 2), in: text)
    {
      words = String(text[inner])
    }
    return words.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// Which say each prompt is (S20.1, `ownPromptOf`): by key of the prompt, the say it matched.
  public static func ownPrompts(_ prompts: [ChatThreadPrompt], _ says: [ChatThreadSay]) -> [String: ChatThreadSay] {
    struct Pair {
      let prompt: ChatThreadPrompt
      let promptAt: Int64
      let say: ChatThreadSay
      let distance: Int64
      let order: Int
    }
    var pairs: [Pair] = []
    let sayWords = says.map { promptWords($0.text) }
    for prompt in prompts {
      guard let promptAt = prompt.at else { continue }
      // a member's preview may be cut inside its last character: it is dropped first (from its words, a code point, as
      // the Mac drops it), and the rest is a start
      let read = promptWords(prompt.text)
      let words = prompt.preview ? String(String.UnicodeScalarView(read.unicodeScalars.dropLast())) : read
      if words.isEmpty { continue }
      for (index, say) in says.enumerated() {
        let same = prompt.preview ? sayWords[index].hasPrefix(words) : sayWords[index] == words
        guard same else { continue }
        let distance = abs(promptAt - say.anchor)
        if distance <= promptMatchMs {
          pairs.append(Pair(prompt: prompt, promptAt: promptAt, say: say, distance: distance, order: pairs.count))
        }
      }
    }
    // nearest first; a tie goes to the older prompt, then to the older say, then to the order they were met in
    pairs.sort { a, b in
      if a.distance != b.distance { return a.distance < b.distance }
      if a.promptAt != b.promptAt { return a.promptAt < b.promptAt }
      if a.say.anchor != b.say.anchor { return a.say.anchor < b.say.anchor }
      return a.order < b.order
    }
    var matched: [String: ChatThreadSay] = [:]
    var taken = Set<String>()
    for pair in pairs where matched[pair.prompt.key] == nil && !taken.contains(pair.say.key) {
      matched[pair.prompt.key] = pair.say
      taken.insert(pair.say.key)
    }
    return matched
  }

  /// A turn's prompt as the rule reads it (`promptFactsOf`). Nil for a turn with no prompt.
  public static func prompt(session: String, turn: ChatThreadTurn) -> ChatThreadPrompt? {
    guard let prompt = turn.prompt else { return nil }
    return ChatThreadPrompt(key: "t:\(session):\(turn.key)", text: prompt.text, at: prompt.at, preview: prompt.preview)
  }

  // MARK: A turn

  private static let turnStates: Set<String> = ["finished", "failed", "stopped", "cut_off", "open", "unknown"]

  /// A turn's state as this build reads it: a state it does not know reads `unknown`, as the shared view reads it.
  public static func turnState(_ state: String) -> String { turnStates.contains(state) ? state : "unknown" }

  /// Whether the record's failed line at `at` stands in the turn's span (S20.2 as amended): from its first activity
  /// to its last and five seconds after; an `open` turn's span has no end. A turn with no time holds none.
  static func spanHolds(_ turn: ChatThreadTurn, _ at: Int64) -> Bool {
    guard let from = turn.firstAt, at >= from else { return false }
    if turnState(turn.state) == "open" { return true }
    return at <= (turn.lastAt ?? from) + failedLineGraceMs
  }

  /// Whether a turn of `session` holds the record's failed line (S20.2 as amended 2026-11-28, the Mac's
  /// `turnHoldsFailed`): a line whose session is known only in a turn of that session, and there by its span; a line
  /// written before its run named a session by its time alone. So an earlier session's newest turn, open for good once
  /// its run moved on, never takes a later session's line.
  static func holdsFailed(_ turn: ChatThreadTurn, of session: String, _ line: ChatThreadFailedLine) -> Bool {
    (line.session == nil || line.session == session) && spanHolds(turn, line.at)
  }

  /// The record's failed lines placed (S20.2 as amended, the Mac's `recordFailedPlacesOf`): the one each turn draws
  /// after it, by its row's key, and the lines no turn's span holds, which stand as items. The lines are taken in time
  /// order. A line belongs to the LATEST turn of its own session whose span holds it (`holdsFailed`; by first
  /// activity, then the chain's order); a turn
  /// that reads `unknown` or `open` draws the first line it holds, one at most; a turn that reads `failed` draws its own
  /// outcome instead, and a turn cut off, stopped or finished draws none. A line no span holds stands as an item by its
  /// time, unless the last turn before it in its session reads `failed`.
  static func failedLines(
    chain: [String], turns: [String: [ChatThreadTurn]], facts: [ChatThreadFact]
  ) -> (drawnAfter: [String: ChatThreadFailedLine], unheld: [ChatThreadFailedLine]) {
    struct Span {
      let key: String
      let session: String
      let turn: ChatThreadTurn
      let place: Int

      /// later by first activity, then by the chain's order
      func later(than other: Span) -> Bool {
        let (mine, theirs) = (turn.firstAt ?? 0, other.turn.firstAt ?? 0)
        return mine != theirs ? mine > theirs : place > other.place
      }
    }
    var spans: [Span] = []
    for session in chain {
      for turn in turns[session] ?? [] {
        spans.append(Span(key: "t:\(session):\(turn.key)", session: session, turn: turn, place: spans.count))
      }
    }
    let lines = facts.enumerated().compactMap { order, fact -> (line: ChatThreadFailedLine, order: Int)? in
      if case .failed(let line) = fact { return (line, order) }
      return nil
    }.sorted { a, b in a.line.at != b.line.at ? a.line.at < b.line.at : a.order < b.order }
    var after: [String: ChatThreadFailedLine] = [:]
    var unheld: [String] = []
    for (line, _) in lines {
      var owner: Span?
      for span in spans where holdsFailed(span.turn, of: span.session, line) {
        if let held = owner, !span.later(than: held) { continue }
        owner = span
      }
      if let owner {
        let state = turnState(owner.turn.state)
        // at most one a turn: the first its span holds
        if state == "unknown" || state == "open", after[owner.key] == nil { after[owner.key] = line }
        continue
      }
      // no span holds it: an item by its time, unless History's service says the turn before it failed
      var before: Span?
      for span in spans where span.session == line.session {
        guard let first = span.turn.firstAt, first <= line.at else { continue }
        if let held = before, !span.later(than: held) { continue }
        before = span
      }
      if let before, turnState(before.turn.state) == "failed" { continue }
      unheld.append(line.key)
    }
    // the items stand in the facts' order
    let items = Set(unheld)
    let ordered = facts.compactMap { fact -> ChatThreadFailedLine? in
      if case .failed(let line) = fact, items.contains(line.key) { return line }
      return nil
    }
    return (after, ordered)
  }

  /// The sides a turn row opens and ends on, as the shared view reads them for the agent's lead: a prompt is yours,
  /// its parts the agent's; a turn with no prompt opens on its parts.
  static func sides(_ turn: ChatThreadTurn) -> (first: Side, last: Side) {
    let parts = !turn.parts.isEmpty
    if turn.prompt == nil { return parts ? (.agent, .agent) : (.none, .none) }
    return (.person, parts ? .agent : .person)
  }

  // MARK: The words

  /// A stretch's line (S19.4, HR-D28 (b)): its tools less its calls to VibeField's own MCP server, said "Used 9
  /// tools", nil (the line hidden) at 0. Nothing by kind.
  public static func usedToolsWords(_ run: ChatThreadTurn.Run) -> String? {
    let ours = run.mcp.first { $0.server == ownServer }?.calls ?? 0
    let count = run.tools - ours
    return count > 0 ? ChatFlowWords.tools(Int(count)) : nil
  }

  /// The line after a turn: a failed turn alone says it couldn't finish; every other state, one this build does not
  /// know included, says nothing.
  public static func outcomeWords(_ state: String, name: String) -> String? {
    state == "failed" ? ChatFlowWords.failed(name) : nil
  }

  /// The agent runtime's seven kinds, read from a recorded tool's canonical action (rosetta's `ToolAction`).
  public static func toolKind(_ action: String, namespace: String?) -> String {
    if namespace == "mcp" { return "mcp" }
    switch action {
    case "shell", "code_execute", "process": return "command"
    case "web_search": return "web-search"
    case "web_fetch", "web_navigate": return "browser"
    case "file_read", "file_list", "file_search", "code_lookup": return "file-read"
    case "file_change": return "file-edit"
    default: return "other"
    }
  }

  /// A row of a stretch, opened (`threadRowWords`): a tool by its kind in VibeField's words, then what it touched (a
  /// command's first line, a search's words, an address, a path). An MCP tool and any other say nothing of what they
  /// touched (a tool's own name and its input are the agent's, AR-L1). A thought, a notice and any other row draw no
  /// line. `entry` is rosetta's row (`TimelineEntry`), read tolerantly.
  public static func rowWords(_ entry: JSONValue) -> (words: String, detail: String?)? {
    guard entry["body"]?["type"]?.stringValue == "tool_use", let tool = entry["body"]?["tool"] else { return nil }
    let action = tool["action"] ?? .null
    let kind = toolKind(action["type"]?.stringValue ?? "", namespace: tool["native"]?["namespace"]?.stringValue)
    let words = ChatFlowWords.tool(kind)
    let detail = kind == "mcp" || kind == "other" ? "" : touched(action)
    return (words, detail.isEmpty ? nil : detail)
  }

  /// What a tool touched (`touchedOf`).
  static func touched(_ action: JSONValue) -> String {
    switch action["type"]?.stringValue ?? "" {
    case "shell": return firstLine(action["command"])
    case "code_execute": return firstLine(action["code"])
    case "web_search": return (action["query"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    case "web_fetch", "web_navigate": return resource(action["url"])
    case "file_read": return resource(action["targets"]?.arrayValue?.first?["resource"])
    case "file_list": return resource(action["directory"])
    case "file_search", "code_lookup":
      return (action["query"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    case "file_change": return resource(action["changes"]?.arrayValue?.first?["path"])
    default: return ""
    }
  }

  /// A text's first line, trimmed: an inline text's, or a stored member's preview.
  static func firstLine(_ text: JSONValue?) -> String {
    guard let text, text.objectValue != nil else { return "" }
    let whole = text["type"]?.stringValue == "inline" ? text["text"]?.stringValue : text["preview"]?.stringValue
    let first = (whole ?? "").split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }.first
    return (first.map(String.init) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// What a resource names: a path, an address, nothing else.
  static func resource(_ value: JSONValue?) -> String {
    guard let value, value.objectValue != nil else { return "" }
    switch value["type"]?.stringValue {
    case "file", "directory": return value["path"]?.stringValue ?? ""
    case "url": return value["url"]?.stringValue ?? ""
    default: return ""
    }
  }

  // MARK: The placement (S10.3, rosetta's `conversationRowsOf` and `conversationLeads`)

  /// Whose a part of a row is.
  public enum Side: Sendable, Equatable {
    case agent, person, none
  }

  /// One row of the shared view, by key: a session's boundary (`b:<sid>`), a day (`d:<sid>:<turnKey>`), a turn
  /// (`t:<sid>:<turnKey>`), a host's item (`i:<item.key>`) or the tail (`tail`).
  public struct Row: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
      case boundary, day, turn, item, tail
    }

    public let kind: Kind
    public let key: String
    public let session: String?
    public let turn: String?
    public let item: String?
  }

  /// What the rows are made from: each session of the chain with its turns' keys and first times, oldest first.
  public struct RowsSession: Sendable, Equatable {
    public let session: String
    public let turns: [RowsTurn]

    public init(session: String, turns: [RowsTurn]) {
      self.session = session
      self.turns = turns
    }
  }

  public struct RowsTurn: Sendable, Equatable {
    public let key: String
    public let firstAt: Int64?

    public init(key: String, firstAt: Int64?) {
      self.key = key
      self.firstAt = firstAt
    }
  }

  /// A host's item placed among the turns: its key and its time.
  public struct RowsItem: Sendable, Equatable {
    public let key: String
    public let at: Int64

    public init(key: String, at: Int64) {
      self.key = key
      self.at = at
    }
  }

  /// The view's rows, in the order it draws them (S10.3, normative): each session of the chain opens with its
  /// boundary; each turn is its turn row, after a day row when the calendar day of its time differs from the turn's
  /// before it (the chain's first turn has one); a turn with no time takes the time of the turn before it; a host's
  /// item stands after the last turn whose time is at or before its own (earlier than every turn, after the first
  /// boundary; with no session at all, at the top), items after one row in time order, ties in the host's order; the
  /// tail, when asked, last. `dayOf` is a calendar-day key in the reader's zone.
  public static func rows(
    sessions: [RowsSession], items: [RowsItem], dayOf: (Int64) -> String, tail: Bool
  ) -> [Row] {
    var times: [Int64?] = []
    var before: Int64?
    for session in sessions {
      for turn in session.turns {
        let at = turn.firstAt ?? before
        times.append(at)
        before = at
      }
    }
    // items by the turn they stand after: the largest index whose suffix minimum is at or before the item
    var slots = Array(repeating: [RowsItem](), count: times.count + 1)
    if !items.isEmpty {
      var suffixMin = Array(repeating: Int64.max, count: times.count)
      var least = Int64.max
      for index in stride(from: times.count - 1, through: 0, by: -1) {
        if let at = times[index], at < least { least = at }
        suffixMin[index] = least
      }
      let sorted = items.enumerated().sorted { a, b in
        a.element.at != b.element.at ? a.element.at < b.element.at : a.offset < b.offset
      }
      for (_, item) in sorted {
        var low = 0
        var high = times.count
        while low < high {
          let mid = (low + high) / 2
          if suffixMin[mid] <= item.at { low = mid + 1 } else { high = mid }
        }
        slots[low].append(item)
      }
    }
    func itemRow(_ item: RowsItem) -> Row {
      Row(kind: .item, key: "i:\(item.key)", session: nil, turn: nil, item: item.key)
    }
    var rows: [Row] = []
    var index = 0
    var day: String?
    for (place, session) in sessions.enumerated() {
      rows.append(Row(kind: .boundary, key: "b:\(session.session)", session: session.session, turn: nil, item: nil))
      if place == 0 { rows += slots[0].map(itemRow) }
      for turn in session.turns {
        if let at = times[index] {
          let here = dayOf(at)
          if here != day {
            rows.append(
              Row(
                kind: .day, key: "d:\(session.session):\(turn.key)", session: session.session, turn: turn.key,
                item: nil))
          }
          day = here
        }
        rows.append(
          Row(kind: .turn, key: "t:\(session.session):\(turn.key)", session: session.session, turn: turn.key, item: nil))
        index += 1
        rows += slots[index].map(itemRow)
      }
    }
    if sessions.isEmpty { rows += slots[0].map(itemRow) }
    if tail { rows.append(Row(kind: .tail, key: "tail", session: nil, turn: nil, item: nil)) }
    return rows
  }

  /// The keys of the rows on which the agent's lead draws: once per run of the agent's rows. A row that opens on the
  /// agent's side draws it when the row before it did not end there; a row that opens on another side and ends on the
  /// agent's draws it inside, on its first part after the prompt.
  public static func leads(_ rows: [Row], sideOf: (Row) -> (first: Side, last: Side)) -> Set<String> {
    var leads = Set<String>()
    var before = Side.none
    for row in rows {
      let (first, last) = sideOf(row)
      if first == .agent ? before != .agent : last == .agent { leads.insert(row.key) }
      before = last
    }
    return leads
  }

  // MARK: The whole thread, as data

  /// Whether History's service does not hold some of the spark's conversation, by the record (`notHeldOf`): a record
  /// that names no run, or a READ conversation with a run, other than the live one, whose lines name no session.
  public static func notHeld(spark: ChatThreadSpark, reading: SparkTranscriptReading, spine: ChatThreadSpine) -> Bool {
    guard case .ready(let runs, _, _, _) = reading else { return false }
    return runs.isEmpty
      || spine.conversations.contains { conversation in
        conversation.read && conversation.unbound.contains { $0 != spark.live }
      }
  }

  /// Whether a conversation of the record other than the latest began at or after `since` (epoch ms): the spine lists
  /// every conversation, folded too (S20.4 as amended 2026-11-28, the Mac's `laterConversationSince`). After a clear,
  /// the cleared line stands only while none did: the next conversation after it has had its first reply once another
  /// began, and the line never comes back at the start of a later one.
  static func laterConversationSince(_ spine: ChatThreadSpine, _ since: Int64) -> Bool {
    spine.conversations.dropLast().contains { SparkEntries.time($0.startedAt) >= since }
  }

  /// Whether a turn of the chain holds a reply at or after `since` (epoch ms): a reply row's own time, else its turn's.
  static func replyAtOrAfter(_ chain: [String], _ turns: [String: [ChatThreadTurn]], _ since: Int64) -> Bool {
    chain.contains { session in
      (turns[session] ?? []).contains { turn in
        turn.knownParts.contains { part in
          guard case .reply(_, let at) = part else { return false }
          return (at ?? turn.firstAt ?? since) >= since
        }
      }
    }
  }

  /// The thread, top to bottom, as data (`threadFlowOf`, S20.4's `flow`). The top holds what stands once at the
  /// thread's top: the earlier conversations' row, the line for a part of VibeField's own lines that failed its check,
  /// the cleared line (HR-D30), the line for a conversation History does not hold, and the hello. Then the shared
  /// view's rows, each expanded as it draws them, with VibeField's facts in its slots, and the foot.
  public static func flow(_ input: ChatThreadFlowInput) -> [ChatThreadFlowItem] {
    guard case .ready(_, _, let dropped, _) = input.reading else { return [] }
    let spark = input.spark
    let name = spark.name
    let spine = input.spine
    let turns = input.turns
    let says = Self.says(input.facts)
    var turnOf: [String: ChatThreadTurn] = [:]
    var prompts: [ChatThreadPrompt] = []
    for session in spine.chain {
      for turn in turns[session] ?? [] {
        turnOf["\(session)\u{0}\(turn.key)"] = turn
        if let prompt = Self.prompt(session: session, turn: turn) { prompts.append(prompt) }
      }
    }
    let matched = Self.ownPrompts(prompts, says)
    let taken = Set(matched.values.map(\.key))
    let placed = Self.failedLines(chain: spine.chain, turns: turns, facts: input.facts)
    let unheld = Set(placed.unheld.map(\.key))
    // the items the view places among the turns: every act, every say no prompt matched, and a failed line no span
    // holds
    let items = input.facts.filter { fact in
      switch fact {
      case .act: true
      case .say(let say): !taken.contains(say.key)
      case .failed(let line): unheld.contains(line.key)
      }
    }
    let itemOf = Dictionary(items.map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })
    let working = spark.facts.working
    let calendar = ChatFlows.calendar(input.locale, input.timeZone)
    let rows = Self.rows(
      sessions: spine.chain.map { session in
        RowsSession(session: session, turns: (turns[session] ?? []).map { RowsTurn(key: $0.key, firstAt: $0.firstAt) })
      },
      items: items.map { RowsItem(key: $0.key, at: $0.at) },
      dayOf: { at in
        let parts = calendar.dateComponents([.year, .month, .day], from: ChatFlows.date(at))
        return "\(parts.year ?? 0)-\(parts.month ?? 0)-\(parts.day ?? 0)"
      },
      tail: working || input.catchingUp)
    let bodyOf = { (row: Row) -> ChatThreadTurn? in turnOf["\(row.session ?? "")\u{0}\(row.turn ?? "")"] }
    let leads = Self.leads(rows) { row in
      switch row.kind {
      case .turn: return bodyOf(row).map(Self.sides) ?? (.agent, .agent)
      case .item:
        let side = itemOf[row.item ?? ""]?.side ?? .none
        return (side, side)
      case .tail: return (.agent, .agent)
      default: return (.none, .none)
      }
    }

    var flow: [ChatThreadFlowItem] = []
    // ── the top ──
    if spine.hidden > 0 {
      flow.append(.earlier(key: "earlier", count: spine.hidden, words: ChatFlowWords.earlier(spine.hidden)))
    }
    if dropped > 0 { flow.append(.honest(key: "dropped", which: .dropped, words: ChatFlowWords.dropped)) }
    let clearedAt = spark.historyClearedAt
    if let clearedAt, !Self.laterConversationSince(spine, SparkEntries.time(clearedAt)),
      !Self.replyAtOrAfter(spine.chain, turns, SparkEntries.time(clearedAt))
    {
      let date = ChatFlowWords.date(at: SparkEntries.time(clearedAt), locale: input.locale, timeZone: input.timeZone)
      flow.append(.cleared(key: "cleared", words: ChatFlowWords.cleared(name, date)))
    }
    let isNew = spark.facts.isNew
    if !isNew, clearedAt == nil, Self.notHeld(spark: spark, reading: input.reading, spine: spine),
      !Self.replyAtOrAfter(spine.chain, turns, .min)
    {
      flow.append(.honest(key: "not-held", which: .notHeld, words: ChatFlowWords.notHeld(name)))
    }
    let spoken =
      !says.isEmpty
      || spine.chain.contains { session in
        (turns[session] ?? []).contains { turn in
          turn.prompt != nil || turn.knownParts.contains { if case .reply = $0 { true } else { false } }
        }
      }
    if isNew, !spoken {
      flow.append(
        .hello(
          key: "hello", seed: spark.facts.seed, status: spark.facts.status, words: ChatFlowWords.hello(name),
          starters: input.starters ?? ChatFlowWords.starters))
    }

    // ── the rows ──
    let many = Set(spine.chain.compactMap { spine.conversationOf[$0]?.index }).count > 1
    var before: String?
    for row in rows {
      switch row.kind {
      case .boundary:
        let after = row.session ?? ""
        let opens = spine.conversationOf[after]
        let was = before.flatMap { spine.conversationOf[$0] }
        // a conversation's opening line: between two conversations, and at the top once the earlier ones are open
        if let opens, was.map({ $0.index != opens.index }) ?? many {
          let date = ChatFlowWords.date(
            at: SparkEntries.time(opens.startedAt), locale: input.locale, timeZone: input.timeZone)
          flow.append(.conversation(key: row.key, words: ChatFlowWords.conversation(date)))
        }
        before = after
      case .day:
        if let at = bodyOf(row)?.firstAt {
          flow.append(
            .day(
              key: row.key,
              words: ChatFlowWords.day(at: at, now: input.now, locale: input.locale, timeZone: input.timeZone)))
        }
      case .turn:
        guard let turn = bodyOf(row) else { break }
        let session = row.session ?? ""
        if let prompt = Self.prompt(session: session, turn: turn) {
          let say = matched[prompt.key]
          flow.append(
            .prompt(
              key: row.key, session: session, turn: turn.key, text: prompt.text, say: say?.key,
              chips: say?.chips ?? [], receipt: say?.receipt))
        }
        var lead = leads.contains(row.key)
        func take() -> Bool {
          defer { lead = false }
          return lead
        }
        if turn.partsOmitted > 0 {
          flow.append(
            .omitted(
              key: "omitted:\(session):\(turn.key)", session: session, turn: turn.key, count: turn.partsOmitted,
              words: ChatFlowWords.omittedParts(turn.partsOmitted), lead: take()))
        }
        for part in turn.knownParts {
          switch part {
          case .reply(let id, _):
            flow.append(.answer(key: "answer:\(session):\(id)", session: session, turn: turn.key, row: id, lead: take()))
          case .run(let run):
            flow.append(
              .run(
                key: "run:\(session):\(turn.key):\(ordinalWords(run.first))", session: session, turn: turn.key,
                words: Self.usedToolsWords(run), first: run.first, last: run.last, media: run.media + run.mediaOmitted,
                lead: take()))
          case .compaction(let id):
            flow.append(
              .compaction(
                key: "compaction:\(session):\(id)", session: session, turn: turn.key,
                words: ChatFlowWords.compaction(name), lead: take()))
          case .request, .other:
            // a request draws no line in the thread: the needs-you card holds an ask
            break
          }
        }
        if let outcome = Self.outcomeWords(turn.state, name: name) {
          flow.append(.failed(key: "failed:\(session):\(turn.key)", from: .history, words: outcome))
        }
        if let line = placed.drawnAfter[row.key] {
          flow.append(.failed(key: line.key, from: .record, words: line.words))
        }
      case .item:
        guard let item = itemOf[row.item ?? ""] else { break }
        switch item {
        case .say(let say):
          flow.append(.say(key: say.key, text: say.text, chips: say.chips, receipt: say.receipt))
        case .act(let act):
          flow.append(
            .act(key: act.key, what: act.what, words: act.words, crew: act.crew, lead: leads.contains(row.key)))
        case .failed(let line):
          flow.append(.failed(key: line.key, from: .record, words: line.words))
        }
      case .tail:
        if input.catchingUp {
          flow.append(.catchingUp(key: "tail", words: ChatFlowWords.catchingUp))
        } else {
          flow.append(.thinking(key: "tail", words: ChatFlowWords.thinking, lead: leads.contains(row.key)))
        }
      }
    }
    return flow
  }

  /// An ordinal as the Mac's key spells it: rosetta's are whole numbers.
  static func ordinalWords(_ ordinal: Double) -> String {
    ordinal.rounded() == ordinal && abs(ordinal) < 1e15 ? String(Int64(ordinal)) : String(ordinal)
  }
}
