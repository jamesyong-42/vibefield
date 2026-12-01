import Foundation

// IOS-12c (M-c1; PC-L1, one Chat; DESIGN.md §8 "Chat's thread", §9 "Chat's words") — WHAT CHAT READS OF A SPARK, AND
// ITS WORDS, on the phone: the facts the Mac reads of a spark's entry (`ChatFlowSpark`), this phone's sends the record
// does not show yet, a bubble's receipt, and Chat's words, which the thread's rules (`ChatThreadRules`) draw with.
// HR-V7 (vfp-7, 2026-11-28; S20.5) — the record's fold that stood here (field-app's `transcriptItemsOf`, ported line
// for line and held to the nine `chat-flow.*` goldens) is retired with those goldens: the thread draws History's turns
// and VibeField's facts (`ChatThreadRules`, held to the `chat-thread` goldens), and the fold read by nothing since
// vfp-6b goes, with its rows (`ChatFlowItem`, `ChatFlow`), its honest kinds (`ChatHonest`) and the two lines only it
// said (the record began after the spark first worked; a part written while VibeField restarted). A word this build
// does not know draws no word of its own (the tolerant reader).
//
// The thread reads a spark as `ChatFlowSpark`: the nine facts the Mac reads of its entry, and nothing else. Each plane
// derives them from its own entry; the phone's derivation is `ChatFlowSpark(entry:)`, below, with its one departure
// stated there.

/// What the flow reads of a spark (the Mac's `SparkEntry`, as `transcriptItemsOf` reads it).
public struct ChatFlowSpark: Sendable, Equatable {
  public let name: String
  public let seed: UInt32
  public let status: SparkStatus
  /// When its record says it first worked; nil when it says never, or nothing.
  public let turnedAt: String?
  /// NS-D4's "a new spark" (`sparkIsNew`): the hello stands while it is new and its conversation empty.
  public let isNew: Bool
  public let awake: Bool
  /// Its own run waits on you in its pane.
  public let blocked: Bool
  /// The needs-you queue holds an item of it.
  public let waiting: Bool
  /// Its own run is on the board, alive and at work.
  public let working: Bool

  public init(
    name: String, seed: UInt32, status: SparkStatus, turnedAt: String?, isNew: Bool, awake: Bool, blocked: Bool,
    waiting: Bool, working: Bool
  ) {
    self.name = name
    self.seed = seed
    self.status = status
    self.turnedAt = turnedAt
    self.isNew = isNew
    self.awake = awake
    self.blocked = blocked
    self.waiting = waiting
    self.working = working
  }

  /// The phone's reading of its own entry. `isNew` is `sparkIsNew` (`thread-items.ts`) on the remote cut, which
  /// carries no run `turnedAt`: with its own run on the board, the phone reads the record alone, where the Mac also
  /// takes the run's own word that it turned. The phone's hello stands until the record says it turned; the list is
  /// read again as the run's row appears, so the two agree once it is.
  public init(entry: SparkEntry) {
    let spark = entry.spark
    let isNew: Bool
    if let session = spark.session {
      if let run = entry.run {
        isNew = run.monitorRow.pending == nil && spark.turned == .never
      } else {
        isNew = !session.live && spark.turned == .never
      }
    } else {
      isNew = true
    }
    let turnedAt: String?
    if case .at(let at) = spark.turned { turnedAt = at } else { turnedAt = nil }
    let row = entry.run?.monitorRow
    self.init(
      name: spark.name, seed: spark.seed, status: entry.status, turnedAt: turnedAt, isNew: isNew, awake: entry.awake,
      blocked: entry.blocked, waiting: !entry.items.isEmpty,
      working: row?.alive == true && row?.status == .working)
  }
}

/// A send this phone made that the record does not show yet: drawn at the press, matched to its `you` line by its
/// request id. `state` is the say's receipt, nil until fieldd answers.
public struct ChatPendingSay: Sendable, Equatable {
  public let requestId: String
  public let text: String
  public let chips: [SparkTranscriptChip]
  /// When it was pressed (ISO).
  public let at: String
  public let state: String?

  public init(requestId: String, text: String, chips: [SparkTranscriptChip], at: String, state: String? = nil) {
    self.requestId = requestId
    self.text = text
    self.chips = chips
    self.at = at
    self.state = state
  }
}

/// A receipt under your bubble, in the phone's words (§9 "Chat on the phone"); `attention` draws it in the attention
/// ink.
public struct ChatReceipt: Sendable, Equatable {
  public let words: String
  public let attention: Bool

  public init(_ words: String, attention: Bool = false) {
    self.words = words
    self.attention = attention
  }
}

/// One starter of the hello: a job it offers, pressed to be sent as Send sends.
public struct ChatStarter: Sendable, Equatable {
  /// Each starter's §13 glyph, by the Mac's names: the second wears `session`, Godview's mark (SG-D1 A, 2026-12-01; it
  /// wore `panes`).
  public enum Glyph: String, Sendable, Equatable {
    case agents, session, duplicate
  }

  public let glyph: Glyph
  public let words: String
}

// MARK: - The words (§9 "Chat's words")

public enum ChatFlowWords {
  public static func reading(_ name: String) -> String { "Reading \(name)'s conversation…" }
  public static func unreadable(_ name: String, _ reason: String) -> String {
    "Couldn't read \(name)'s conversation: \(reason)"
  }
  public static func earlier(_ count: Int) -> String { "Earlier conversations (\(count))" }
  public static func conversation(_ date: String) -> String { "A new conversation · \(date)" }
  public static let thinking = "Thinking…"
  public static func tools(_ count: Int) -> String { "Used \(count) \(count == 1 ? "tool" : "tools")" }
  public static func failed(_ name: String) -> String {
    "\(name) couldn't finish — what happened is in \(name)'s terminal"
  }
  public static let dropped = "Part of this conversation couldn't be checked, so it isn't shown"

  /// Each of the agent runtime's seven tool kinds in VibeField's words, never a tool's own name (AR-L1), in the Mac's
  /// order.
  public static let toolKinds: [(kind: String, words: String)] = [
    ("command", "Ran a command"),
    ("web-search", "Searched the web"),
    ("file-read", "Read a file"),
    ("file-edit", "Edited a file"),
    ("browser", "Used the browser"),
    ("mcp", "Used a tool"),
    ("other", "Used a tool"),
  ]

  /// A tool's kind in VibeField's words; a kind this build does not know is a tool.
  public static func tool(_ kind: String) -> String {
    toolKinds.first { $0.kind == kind }?.words ?? "Used a tool"
  }

  /// VibeField's own act, in its words (TH-Q12 (a), CO-Q1 (b)); one this build does not know, in its own.
  public static func act(_ what: String, _ text: String, _ name: String) -> String {
    switch what {
    case "wake": "VibeField told \(name): \(text)"
    case "answer": "You answered \(name): \(text)"
    case "notify": "\(name) told you: \(text)"
    default: text
    }
  }

  /// NS-D4's hello: what a new spark does, as its first words, in its voice. VibeField's words: never sent to the
  /// session, never in its transcript.
  public static func hello(_ name: String) -> String {
    "Hi, I'm \(name). I can start agents for you, keep track of the ones you run, and carry work between them. "
      + "What first?"
  }

  /// NS-D4's three starters, one per job, in the Sparks page's words as ruled, with straight apostrophes.
  public static let starters: [ChatStarter] = [
    ChatStarter(glyph: .agents, words: "Spawn 4 Grok agents to research a topic each"),
    ChatStarter(glyph: .session, words: "Keep track of my agents in vibe-field"),
    ChatStarter(glyph: .duplicate, words: "Have Codex review claude·2's work until it's clean"),
  ]

  /// A day line's words: "Today", "Yesterday", else the weekday and the date ("Mon, Nov 2"), by the phone's clock in
  /// its zone.
  public static func day(at: Int64, now: Int64, locale: Locale, timeZone: TimeZone) -> String {
    let calendar = ChatFlows.calendar(locale, timeZone)
    let when = ChatFlows.date(at)
    let today = ChatFlows.date(now)
    if calendar.isDate(when, inSameDayAs: today) { return "Today" }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: today),
      calendar.isDate(when, inSameDayAs: yesterday)
    {
      return "Yesterday"
    }
    return ChatFlows.format(when, "EEEMMMd", locale, timeZone)
  }

  /// A conversation's date, as its opening line says it ("Nov 3").
  static func date(at: Int64, locale: Locale, timeZone: TimeZone) -> String {
    ChatFlows.format(ChatFlows.date(at), "MMMd", locale, timeZone)
  }
}

// MARK: - The thread's own words (HR-V7)

/// HR-V7 (2026-11-27; DESIGN.md §9 "Chat's words", the thread read from History's service) — the lines the thread
/// says that the record's fold (retired with vfp-7, 2026-11-28) never said, word for word the Mac's (`THREAD_WORDS`,
/// `THREAD_VIEW_WORDS` in `packages/field-app/src/chat/thread-words.ts`), held to the thread's words golden
/// (ChatThreadRulesGoldenTests).
extension ChatFlowWords {
  /// where the agent summarized its own conversation to keep going (HR-D7)
  public static func compaction(_ name: String) -> String { "\(name) summarized the conversation so far" }
  /// History's service restarts or catches up and the thread keeps what it holds (HR-D5)
  public static let catchingUp = "Catching up…"
  /// nothing held and the service restarting, or too old to read a conversation by its turns (HR-D5)
  public static func unavailable(_ name: String) -> String { "\(name)'s conversation isn't available right now." }
  public static let restarting = "VibeField is restarting it."
  public static let tryAgain = "Try again"
  /// at the thread's top after spark history was cleared, until the next conversation's first reply (HR-D30)
  public static func cleared(_ name: String, _ date: String) -> String {
    "\(name)'s earlier conversations were cleared on \(date)."
  }
  /// at the top of a spark that has worked whose conversation History's service does not hold
  public static func notHeld(_ name: String) -> String { "\(name)'s earlier conversation isn't in History." }

  /// A stretch's rows while they are read, when they can't be (the whole line), the row that reads older ones, a turn
  /// whose oldest parts were not sent, a picture that can't be had and its retry, a video's play button (the shared
  /// view's seven drawn strings, in VibeField's words).
  public static let runReading = "Reading…"
  public static let runFailed = "Couldn't read these steps."
  public static let runEarlier = "Earlier steps"
  public static func omittedParts(_ count: Int) -> String {
    "\(count) earlier \(count == 1 ? "step" : "steps") not shown"
  }
  public static let mediaFailed = "Couldn't load this picture."
  public static let mediaRetry = "Try again"
  public static let mediaPlay = "Play video"
}

// MARK: - The receipt

extension ChatFlows {
  /// A say's states as this build names them (`COMPOSE_SAY_STATES`); any other is said as nothing.
  public static let sayStates = ["queued", "waking", "waiting", "delivered", "uncertain", "dropped"]

  /// Your bubble's receipt (TH-Q4 (a); PC-L1): the state fieldd last said, read with the spark as Chat reads it now,
  /// busy or waiting on you. "Delivered" is said under your last bubble alone. A state this build does not know, or
  /// none yet, says nothing.
  public static func receipt(_ state: String?, _ spark: ChatFlowSpark, last: Bool) -> ChatReceipt? {
    let name = spark.name
    switch state {
    case "waking":
      return ChatReceipt("Waking \(name)…")
    case "queued", "waiting":
      if spark.blocked || spark.waiting { return ChatReceipt("Queued · it lands after you answer \(name)") }
      if spark.working { return ChatReceipt("Queued · \(name) is busy; it lands when it's done") }
      return ChatReceipt("Queued")
    case "delivered":
      return last ? ChatReceipt("Delivered") : nil
    case "dropped":
      return ChatReceipt("Not delivered: \(name)'s session ended")
    case "uncertain":
      return ChatReceipt("\(name) may not have it: look in its pane", attention: true)
    default:
      return nil
    }
  }
}

// MARK: - The sends the record shows, and time

public enum ChatFlows {
  /// The request ids of your sends the record shows (its `you` lines that carry one): their bubbles are the record's,
  /// and this phone's own are let go.
  public static func saidRequests(_ reading: SparkTranscriptReading) -> Set<String> {
    guard case .ready(let runs, let lines, _, _) = reading else { return [] }
    return saidRequests(runs: runs, lines: lines)
  }

  static func saidRequests(runs: [SparkTranscriptRun], lines: [String: [SparkTranscriptKnownLine]]) -> Set<String> {
    var said = Set<String>()
    for run in runs {
      for line in lines[run.runtimeRunId] ?? [] {
        if case .you(let you) = line.body, let id = you.requestId, !id.isEmpty { said.insert(id) }
      }
    }
    return said
  }

  // MARK: Time

  static func date(_ ms: Int64) -> Date { Date(timeIntervalSince1970: Double(ms) / 1000) }

  static func calendar(_ locale: Locale, _ timeZone: TimeZone) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.locale = locale
    calendar.timeZone = timeZone
    return calendar
  }

  static func format(_ date: Date, _ template: String, _ locale: Locale, _ timeZone: TimeZone) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.timeZone = timeZone
    formatter.calendar = calendar(locale, timeZone)
    formatter.setLocalizedDateFormatFromTemplate(template)
    return formatter.string(from: date)
  }
}
