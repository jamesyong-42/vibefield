import Foundation

// HR-V7 (2026-11-27; S20, S17 item 2, S16 item 9, S21; DESIGN.md §8 "The phone's Chat", the thread, "No second road";
// §9 "Chat on the phone") — THE THREAD'S MODEL. Pure: the spark, its record as the reader holds it, whether the keeping
// desktop writes the spine, how that desktop answers, and the feed of the chain's reads, in; what the thread's place
// draws, out: its rows (`ChatThreadRules.flow`), under the away line while the desktop is away and the phone holds them
// (PC-L4), or one of the holds when there is nothing to draw. Never a blank, and never a second road (HR-D16): when
// History on the keeping desktop can't be read and nothing is held, the place says why, with the mark at rest.
//
// The holds, in the order they are judged:
// - the record's first read: "Reading ‹name›'s conversation…", the mark moving (§8, the first read holds with the
//   mark); and when it can't be read, "Couldn't read ‹name›'s conversation: ‹fieldd's words›";
// - a desktop away with nothing held: "‹desktop› isn't answering" over "‹name›'s conversation opens when it answers.",
//   or "‹desktop› is asleep" over "‹name›'s conversation opens when it wakes.";
// - a desktop whose ticket says no spine (a VibeField from before this change): "‹desktop› can't show this
//   conversation yet" over "Update VibeField on ‹desktop›.". Send keeps working there (build question 13, ruled at its
//   lean 2026-11-26);
// - nothing held and every read of the chain ended, the newest's answer said: History's service too old to read a
//   conversation by its turns gives "‹name›'s conversation isn't available right now." over "VibeField is
//   restarting it." and Try again (the thread's Not available state of DESIGN.md §8, word for word, 2026-11-27: no
//   sentence of its own), and so does a read the phone could not have (the desktop did not answer, no grant, no
//   pages: the phone's own log words never reach the screen); a grant fieldd refused gives the first read's second
//   line, "Couldn't read ‹name›'s conversation: ‹fieldd's words›", with no Try again (HR-V7, 2026-11-28: DESIGN.md
//   §8 "The thread's states" keeps Not available for a service restarting, too old or not answering);
// - a session the service is still reading (its first read, or withheld behind it) with nothing held: the reading hold;
//   a newest session History holds with no turn yet is no hold: its rows are drawn (HR-V7, 2026-11-28).
// Catching up… stands at the flow's foot while the service reads again and the thread keeps what it holds (HR-D5).
// HR-V7 (2026-11-30; DESIGN.md §8 "The thread's states", Not available, as amended 2026-11-30) — no session of the
// spark held, the keeping desktop answering, and History's service on it not serving: History's service writes the
// spine, so no session of a new run is ever named, and the flow draws its own rows and then the Mac's Not available
// state, before Thinking…, never a blank where a reply would be. A service starting, restarting or rebuilding (or in a
// phase this build has not heard of) says both lines, its mark at work; one not set up, failed or stopped says the first
// line alone, its mark at rest. No Try again: the phone holds no door that starts History's service again (the Mac's
// press over a failed one is History's restart), and a service coming back by itself leaves the state at ready. Not
// over a spark's hello, and never a guess: a status not heard yet draws nothing. "‹name›'s earlier conversation isn't in
// History." is not said over it: with the service down that would be a guess.

/// History's service on the keeping desktop as the thread says it while no session of the spark is held: the Mac's fold
/// of `IndexStatus.rosettad.phase` (`threadHistoryOf`), phase for phase, held to the Mac's by
/// `chat-thread-history.golden.json`.
public enum ChatThreadHistory: Sendable, Equatable {
  /// `ready`: a session not named yet is an ordinary first turn (the Mac's null)
  case serving
  /// starting, restarting, rebuilding, or a phase this build has not heard of: it comes back by itself
  case coming
  /// the supervisor gave up on it: only a restart leaves it (the Mac's Try again; the phone holds no such door)
  case failed
  /// not set up, or stopped: nothing in Chat can start it
  case resting

  /// The phases besides `failed` that the supervisor does not leave by itself (the Mac's `HISTORY_RESTING`).
  public static let restingPhases: Set<String> = ["unconfigured", "stopped"]

  /// The service's fold of its daemon's phase; nil while no phase is heard (never a guess).
  public static func of(phase: String?) -> ChatThreadHistory? {
    guard let phase else { return nil }
    if phase == "ready" { return .serving }
    if phase == "failed" { return .failed }
    return restingPhases.contains(phase) ? .resting : .coming
  }
}

/// How the keeping desktop answers the phone.
public enum ChatThreadStanding: Sendable, Equatable {
  case answering
  /// it does not answer
  case silent
  case asleep
}

/// A hold: the thread's place says one thing, centred, with the mark.
public enum ChatThreadHold: Sendable, Equatable {
  /// the first read: the mark moving over its line
  case reading(line: String)
  /// the record can't be read, in fieldd's words
  case unreadable(line: String)
  /// the keeping desktop away and nothing held: the mark at rest over its line and what stands under it
  case away(line: String, under: String)
  /// a desktop with no spine to give: the mark at rest; Send keeps working
  case cannotShow(line: String, under: String)
  /// History's service can't give the conversation now: the two lines and Try again
  case unavailable(line: String, under: String, act: String)

  /// whether the mark moves: work is under way
  public var moving: Bool {
    if case .reading = self { return true }
    return false
  }
}

/// What the thread's place draws.
public struct ChatThreadModel: Sendable, Equatable {
  /// the hold, when there is nothing to draw
  public let hold: ChatThreadHold?
  /// the thread top to bottom (empty under a hold)
  public let rows: [ChatThreadFlowItem]
  /// the rows are what the phone holds of a desktop that is away: drawn under the away line (PC-L4)
  public let away: Bool
  /// the spine of what is drawn (its chain is what the reads are asked for)
  public let spine: ChatThreadSpine

  public init(hold: ChatThreadHold?, rows: [ChatThreadFlowItem], away: Bool, spine: ChatThreadSpine) {
    self.hold = hold
    self.rows = rows
    self.away = away
    self.spine = spine
  }
}

/// What the model is made from.
public struct ChatThreadModelInput: Sendable {
  public let spark: ChatThreadSpark
  /// the keeping desktop's name, as the holds say it
  public let desktop: String
  public let standing: ChatThreadStanding
  public let reading: SparkTranscriptReading
  /// whether the keeping desktop writes the spine (its ticket's `spine`); nil before a ticket answered
  public let writesSpine: Bool?
  public let feed: ChatThreadFeed
  /// this phone's sends the record may not show yet, oldest first
  public let pending: [ChatPendingSay]
  /// the earlier conversations were asked for
  public let whole: Bool
  public let now: Int64
  public let locale: Locale
  public let timeZone: TimeZone
  public let starters: [ChatStarter]?
  /// HR-V7 (2026-11-30) — History's service on the keeping desktop, as its status last said; nil while none is heard
  public let history: ChatThreadHistory?

  public init(
    spark: ChatThreadSpark, desktop: String, standing: ChatThreadStanding, reading: SparkTranscriptReading,
    writesSpine: Bool?, feed: ChatThreadFeed, pending: [ChatPendingSay] = [], whole: Bool = false, now: Int64,
    locale: Locale, timeZone: TimeZone, starters: [ChatStarter]? = nil, history: ChatThreadHistory? = nil
  ) {
    self.spark = spark
    self.desktop = desktop
    self.standing = standing
    self.reading = reading
    self.writesSpine = writesSpine
    self.feed = feed
    self.pending = pending
    self.whole = whole
    self.now = now
    self.locale = locale
    self.timeZone = timeZone
    self.starters = starters
    self.history = history
  }
}

/// The holds' words (DESIGN.md §9 "Chat on the phone"; S21), word for word.
public enum ChatThreadHoldWords {
  public static func silent(_ desktop: String) -> String { "\(desktop) isn't answering" }
  public static func opensWhenItAnswers(_ name: String) -> String { "\(name)'s conversation opens when it answers." }
  public static func asleep(_ desktop: String) -> String { "\(desktop) is asleep" }
  public static func opensWhenItWakes(_ name: String) -> String { "\(name)'s conversation opens when it wakes." }
  public static func cannotShow(_ desktop: String) -> String { "\(desktop) can't show this conversation yet" }
  public static func update(_ desktop: String) -> String { "Update VibeField on \(desktop)." }
}

public enum ChatThreadModels {
  /// The thread's place, as drawn now.
  public static func model(_ input: ChatThreadModelInput) -> ChatThreadModel {
    let spark = input.spark
    let name = spark.name
    let away = input.standing != .answering
    func hold(_ hold: ChatThreadHold) -> ChatThreadModel {
      ChatThreadModel(hold: hold, rows: [], away: false, spine: .empty)
    }
    func awayHold() -> ChatThreadHold {
      input.standing == .asleep
        ? .away(line: ChatThreadHoldWords.asleep(input.desktop), under: ChatThreadHoldWords.opensWhenItWakes(name))
        : .away(line: ChatThreadHoldWords.silent(input.desktop), under: ChatThreadHoldWords.opensWhenItAnswers(name))
    }
    switch input.reading {
    case .reading:
      return hold(away ? awayHold() : .reading(line: ChatFlowWords.reading(name)))
    case .unreadable(let reason, _):
      return hold(away ? awayHold() : .unreadable(line: ChatFlowWords.unreadable(name, reason)))
    case .ready:
      break
    }
    // a desktop on a VibeField from before the spine has none to give: the thread never reads another road (HR-D16)
    if input.writesSpine == false {
      return hold(
        .cannotShow(
          line: ChatThreadHoldWords.cannotShow(input.desktop), under: ChatThreadHoldWords.update(input.desktop)))
    }
    let spine = ChatThreadRules.spine(input.reading, whole: input.whole, live: spark.live)
    let chain = spine.chain
    let reads = input.feed.reads(of: chain)
    // nothing held of the chain holds the place, unless its newest session answered with no turn: History holds it
    // with nothing in it yet, so its rows are drawn (the top, your sends), never a reading that never ends
    if let newest = chain.last, !input.feed.holds(chain), !input.feed.answeredEmpty(newest) {
      if away { return hold(awayHold()) }
      let stuck = !reads.isEmpty && reads.allSatisfy { read in
        switch read {
        case .unsupported, .refused, .unavailable: true
        default: false
        }
      }
      // every read ended with nothing held: the newest session's answer is said
      if stuck, let newest = chain.reversed().lazy.compactMap({ input.feed.reads[$0] }).first {
        if case .refused(let words) = newest {
          return hold(.unreadable(line: ChatFlowWords.unreadable(name, words)))
        }
        return hold(
          .unavailable(
            line: ChatFlowWords.unavailable(name), under: ChatFlowWords.restarting, act: ChatFlowWords.tryAgain))
      }
      return hold(.reading(line: ChatFlowWords.reading(name)))
    }
    // Catching up… at the foot while a session of the chain is read again, or still read behind its first read
    let catchingUp = reads.contains { $0 == .catchingUp || $0 == .withheld }
    let facts = ChatThreadRules.facts(spark: spark, reading: input.reading, spine: spine, pending: input.pending)
    var rows = ChatThreadRules.flow(
      ChatThreadFlowInput(
        spark: spark, reading: input.reading, spine: spine, facts: facts, turns: input.feed.turns(of: chain),
        catchingUp: catchingUp, now: input.now, locale: input.locale, timeZone: input.timeZone,
        starters: input.starters))
    // no session held and History's service not serving: Not available after the thread's rows, before Thinking…;
    // the line that History does not hold the conversation is not said over it, since nothing could list the runs
    // (the Mac's `historyDown`, 2026-11-30)
    if chain.isEmpty, !away, let down = input.history, down != .serving, !rows.contains(where: \.isHello) {
      let state = ChatThreadFlowItem.unavailable(
        key: "unavailable", line: ChatFlowWords.unavailable(name),
        under: down == .coming ? ChatFlowWords.restarting : nil, resting: down != .coming)
      rows.removeAll(where: \.isNotHeld)
      rows.insert(state, at: rows.firstIndex(where: \.isFoot) ?? rows.count)
    }
    return ChatThreadModel(hold: nil, rows: rows, away: away, spine: spine)
  }
}

extension ChatThreadFlowItem {
  /// a new spark's hello: it has no conversation yet
  fileprivate var isHello: Bool {
    if case .hello = self { return true }
    return false
  }

  /// "‹name›'s earlier conversation isn't in History."
  fileprivate var isNotHeld: Bool {
    if case .honest(_, .notHeld, _) = self { return true }
    return false
  }

  /// the flow's foot: Thinking…, or Catching up…
  fileprivate var isFoot: Bool {
    switch self {
    case .thinking, .catchingUp: true
    default: false
    }
  }
}
