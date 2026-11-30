import Foundation
import Testing

@testable import FieldProduct

/// HR-V7 (2026-11-27; S20, S17 item 2, S21; DESIGN.md §8 "The phone's Chat", "No second road") — the thread's model:
/// its rows when there is anything to draw, under the away line while the desktop is away, and its holds, word for
/// word, when there is nothing to draw.
@Suite("HR-V7 — the thread's model: its rows and its holds")
struct ChatThreadModelTests {
  static let mac = String(repeating: "3a7f", count: 16)
  static let run = "run-01JC4MA2K3"
  static let at: Int64 = 1_795_600_000_000

  static func line(_ seq: Int64, _ kind: String, _ fields: [String: JSONValue]) -> JSONValue {
    var object: [String: JSONValue] = [
      "v": .int(1), "seq": .int(seq), "mac": .string(mac), "kind": .string(kind),
      "at": .string("2026-11-27T10:00:0\(seq).000Z"),
    ]
    for (key, value) in fields { object[key] = value }
    return .object(object)
  }

  /// A record of one fresh run; `session` names the session its run holds, if any.
  static func reading(session: String?) -> SparkTranscriptReading {
    var raw: [JSONValue] = [line(1, "run", ["runtimeRunId": .string(run), "fresh": .bool(true)])]
    if let session { raw.append(line(2, "session", ["session": .string(session)])) }
    return .of(
      runs: [SparkTranscriptRun(runtimeRunId: run, startedAt: "2026-11-27T10:00:00.000Z", fresh: true)],
      raw: [run: raw])
  }

  /// A record of one fresh run whose `session` lines name each of `sessions` in turn: a chain of them, oldest first.
  static func chain(_ sessions: [String]) -> SparkTranscriptReading {
    var raw: [JSONValue] = [line(1, "run", ["runtimeRunId": .string(run), "fresh": .bool(true)])]
    for (index, session) in sessions.enumerated() {
      raw.append(line(Int64(index + 2), "session", ["session": .string(session)]))
    }
    return .of(
      runs: [SparkTranscriptRun(runtimeRunId: run, startedAt: "2026-11-27T10:00:00.000Z", fresh: true)],
      raw: [run: raw])
  }

  static func spark(new: Bool = false, live: String? = nil, working: Bool = false) -> ChatThreadSpark {
    ChatThreadSpark(
      facts: ChatFlowSpark(
        name: "Vela", seed: 7, status: .ready, turnedAt: new ? nil : "2026-11-02T09:05:00.000Z", isNew: new,
        awake: true, blocked: false, waiting: false, working: working),
      historyClearedAt: nil, live: live)
  }

  static func turn(_ key: String) -> ChatThreadTurn {
    ChatThreadTurn(
      key: key, firstAt: at, lastAt: at + 1_000, prompt: ChatThreadTurn.Prompt(at: at, text: "Run the tests"),
      parts: [.reply(row: "\(key)-r", at: at + 1_000)], state: "finished")
  }

  static func model(
    reading: SparkTranscriptReading = reading(session: "s1"), standing: ChatThreadStanding = .answering,
    writesSpine: Bool? = true, feed: ChatThreadFeed = ChatThreadFeed(), spark: ChatThreadSpark = spark(),
    pending: [ChatPendingSay] = [], history: ChatThreadHistory? = nil
  ) -> ChatThreadModel {
    ChatThreadModels.model(
      ChatThreadModelInput(
        spark: spark, desktop: "studio", standing: standing, reading: reading, writesSpine: writesSpine, feed: feed,
        pending: pending, now: at + 60_000, locale: Locale(identifier: "en_US_POSIX"),
        timeZone: TimeZone(identifier: "UTC") ?? .gmt, history: history))
  }

  static func held(_ session: String = "s1") -> ChatThreadFeed {
    var feed = ChatThreadFeed()
    feed.snapshot(session, turns: [turn("t1")], moreBefore: false, withheld: false)
    return feed
  }

  @Test("the record's first read holds with the moving mark; one that can't be had says so in fieldd's words")
  func recordHolds() {
    let first = Self.model(reading: .reading)
    #expect(first.hold == .reading(line: "Reading Vela's conversation…") && first.rows.isEmpty)
    #expect(first.hold?.moving == true)
    let refused = Self.model(reading: .unreadable(reason: "its desktop is asleep", device: nil))
    #expect(refused.hold == .unreadable(line: "Couldn't read Vela's conversation: its desktop is asleep"))
    #expect(refused.hold?.moving == false)
  }

  @Test("no second road: a desktop away with nothing held holds its place, the mark at rest, in its two words")
  func awayHolds() {
    let silent = Self.model(standing: .silent)
    #expect(
      silent.hold == .away(line: "studio isn't answering", under: "Vela's conversation opens when it answers."))
    let asleep = Self.model(standing: .asleep)
    #expect(asleep.hold == .away(line: "studio is asleep", under: "Vela's conversation opens when it wakes."))
    #expect(asleep.hold?.moving == false)
    // the record not read yet, the desktop away: the same hold, never the reading line
    #expect(Self.model(reading: .reading, standing: .asleep).hold == asleep.hold)
  }

  @Test("opened while the phone holds it: the thread stays as it last read, under the away line")
  func awayOverWhatIsHeld() {
    let model = Self.model(standing: .silent, feed: Self.held())
    #expect(model.hold == nil && model.away)
    #expect(model.rows.contains { $0.key == "answer:s1:t1-r" })
  }

  @Test("a desktop with no spine to give: can't show this conversation yet, Update VibeField; nothing is read")
  func noSpine() {
    let model = Self.model(writesSpine: false, feed: Self.held())
    #expect(
      model.hold == .cannotShow(line: "studio can't show this conversation yet", under: "Update VibeField on studio."))
    #expect(model.rows.isEmpty && model.spine == .empty)
  }

  @Test("History's service too old to read by turns and nothing held: not available, both lines and Try again")
  func unavailable() {
    var old = ChatThreadFeed()
    old.unsupported("s1")
    let expected = ChatThreadHold.unavailable(
      line: "Vela's conversation isn't available right now.", under: "VibeField is restarting it.", act: "Try again")
    #expect(Self.model(feed: old).hold == expected)
    // with what is held, the rows stand instead
    var kept = Self.held()
    kept.unsupported("s1")
    #expect(Self.model(feed: kept).hold == nil)
    var keptRefused = Self.held()
    keptRefused.refused("s1", "studio has not published its doors")
    #expect(Self.model(feed: keptRefused).hold == nil)
  }

  @Test("a read refused with nothing held says the first read's second line, in its words, and offers no Try again")
  func refusedSaysItsWords() {
    var refused = ChatThreadFeed()
    refused.refused("s1", "studio has not published its doors")
    let model = Self.model(feed: refused)
    #expect(model.hold == .unreadable(line: "Couldn't read Vela's conversation: studio has not published its doors"))
    #expect(model.hold?.moving == false)
    // two sessions, both stuck: the newest's answer is the one said
    var two = ChatThreadFeed()
    two.unsupported("s1")
    two.refused("s2", "studio has not published its doors")
    let chained = ChatThreadModels.model(
      ChatThreadModelInput(
        spark: Self.spark(), desktop: "studio", standing: .answering, reading: Self.chain(["s1", "s2"]),
        writesSpine: true, feed: two, now: Self.at, locale: Locale(identifier: "en_US_POSIX"),
        timeZone: TimeZone(identifier: "UTC") ?? .gmt))
    #expect(chained.hold == .unreadable(line: "Couldn't read Vela's conversation: studio has not published its doors"))
    // a read that is not fieldd's refusal (the desktop did not answer, no grant, no pages) is the Not available pair
    // with Try again, never the phone's own log word; it is asked again by Try again
    var silent = ChatThreadFeed()
    silent.unavailable("s1")
    #expect(
      Self.model(feed: silent).hold
        == .unavailable(
          line: "Vela's conversation isn't available right now.", under: "VibeField is restarting it.", act: "Try again"))
    var laterSilent = ChatThreadFeed()
    laterSilent.refused("s1", "studio has not published its doors")
    laterSilent.unavailable("s2")
    let newest = ChatThreadModels.model(
      ChatThreadModelInput(
        spark: Self.spark(), desktop: "studio", standing: .answering, reading: Self.chain(["s1", "s2"]),
        writesSpine: true, feed: laterSilent, now: Self.at, locale: Locale(identifier: "en_US_POSIX"),
        timeZone: TimeZone(identifier: "UTC") ?? .gmt))
    #expect(
      newest.hold
        == .unavailable(
          line: "Vela's conversation isn't available right now.", under: "VibeField is restarting it.", act: "Try again"))
    // with what is held, the rows stand instead
    var kept = Self.held()
    kept.unavailable("s1")
    #expect(Self.model(feed: kept).hold == nil)
  }

  @Test("a newest session History holds with no turn yet is no hold: its rows are drawn, never a reading without end")
  func emptyNewestIsDrawn() {
    var feed = ChatThreadFeed()
    feed.asked("s1")
    feed.snapshot("s1", turns: [], moreBefore: false, withheld: false)
    #expect(Self.model(feed: feed).hold == nil)
    // a run that moved A then B, B with nothing in it yet and A asked: drawn while A is read, never held
    var moved = ChatThreadFeed()
    moved.asked("sB")
    moved.snapshot("sB", turns: [], moreBefore: false, withheld: false)
    moved.asked("sA")
    #expect(Self.model(reading: Self.chain(["sA", "sB"]), feed: moved).hold == nil)
    // still read, with nothing: the reading hold stands, as before
    var asked = ChatThreadFeed()
    asked.asked("s1")
    #expect(Self.model(feed: asked).hold == .reading(line: "Reading Vela's conversation…"))
  }

  @Test("a session still read, or withheld behind its first read, with nothing held: the reading hold, never empty")
  func stillReading() {
    var asked = ChatThreadFeed()
    asked.asked("s1")
    #expect(Self.model(feed: asked).hold == .reading(line: "Reading Vela's conversation…"))
    var withheld = ChatThreadFeed()
    withheld.snapshot("s1", turns: [], moreBefore: false, withheld: true)
    #expect(Self.model(feed: withheld).hold == .reading(line: "Reading Vela's conversation…"))
    #expect(Self.model().hold == .reading(line: "Reading Vela's conversation…"), "not asked yet")
  }

  @Test("the rows: the chain's turns as the flow folds them; Catching up… at the foot while the service reads again")
  func rows() {
    let model = Self.model(feed: Self.held())
    #expect(model.hold == nil && !model.away && model.spine.chain == ["s1"])
    #expect(model.rows.map(\.key) == ["d:s1:t1", "t:s1:t1", "answer:s1:t1-r"])
    var again = Self.held()
    again.catchingUp("s1")
    let catching = Self.model(feed: again)
    #expect(catching.rows.last == .catchingUp(key: "tail", words: "Catching up…"))
  }

  @Test("a session History still withholds, after a drop and a resume that replayed nothing: the reading hold stays")
  func withheldAfterAResume() {
    var feed = ChatThreadFeed()
    feed.asked("s1")
    feed.snapshot("s1", turns: [], moreBefore: false, withheld: true)
    let before = Self.model(feed: feed)
    feed.catchingUp("s1")
    feed.live("s1")
    let after = Self.model(feed: feed)
    #expect(before.hold == .reading(line: "Reading Vela's conversation…"))
    #expect(after.hold == before.hold, "never the rows of an empty session")
    var held = ChatThreadFeed()
    held.asked("s1")
    held.snapshot("s1", turns: [Self.turn("t1")], moreBefore: false, withheld: true)
    held.catchingUp("s1")
    let catching = Self.model(feed: held)
    held.live("s1")
    let live = Self.model(feed: held)
    #expect(catching.rows.last == .catchingUp(key: "tail", words: "Catching up…"))
    #expect(live.rows.last == catching.rows.last, "Catching up… leaves the foot only when History stops withholding")
  }

  @Test("a new spark whose record names no session yet: its hello, from the record alone, with no read asked")
  func hello() {
    let model = Self.model(reading: Self.reading(session: nil), spark: Self.spark(new: true, live: Self.run))
    #expect(model.hold == nil && model.spine.chain.isEmpty && model.spine.pending)
    guard case .hello(_, _, _, let words, _)? = model.rows.first else {
      Issue.record("no hello: \(model.rows)")
      return
    }
    #expect(words.hasPrefix("Hi, I'm Vela."))
  }

  // MARK: - HR-V7 (2026-11-30): no session held and History's service not serving

  /// Your send, pressed a minute before the model's now: its bubble stands with nothing of the run's held.
  static let sent = ChatPendingSay(
    requestId: "rq-1", text: "Run the tests", chips: [], at: "2026-11-27T10:00:30.000Z", state: "delivered")

  /// The Not available state as the flow draws it with no session held.
  static func notAvailable(coming: Bool) -> ChatThreadFlowItem {
    .unavailable(
      key: "unavailable", line: "Vela's conversation isn't available right now.",
      under: coming ? "VibeField is restarting it." : nil, resting: !coming)
  }

  @Test("the service's fold is the Mac's: ready serves, failed apart, two phases rest, every other comes, none is nil")
  func historyFold() {
    #expect(ChatThreadHistory.of(phase: nil) == nil)
    #expect(ChatThreadHistory.of(phase: "ready") == .serving)
    #expect(ChatThreadHistory.of(phase: "failed") == .failed)
    for phase in ["unconfigured", "stopped"] { #expect(ChatThreadHistory.of(phase: phase) == .resting) }
    for phase in ["starting", "restarting", "rebuilding", "a-phase-not-heard-of"] {
      #expect(ChatThreadHistory.of(phase: phase) == .coming, "\(phase)")
    }
  }

  @Test("no session held, the service not set up, failed or stopped: your bubble, then the first line alone, at rest")
  func notAvailableResting() {
    for phase in ["unconfigured", "failed", "stopped"] {
      let model = Self.model(
        reading: Self.reading(session: nil), pending: [Self.sent], history: .of(phase: phase))
      #expect(model.hold == nil && model.spine.chain.isEmpty, "\(phase)")
      guard let at = model.rows.firstIndex(where: { $0.key == "unavailable" }) else {
        Issue.record("\(phase): no Not available after the bubble: \(model.rows)")
        continue
      }
      #expect(model.rows[at] == Self.notAvailable(coming: false), "\(phase)")
      #expect(at == model.rows.count - 1, "\(phase): the state is the flow's last row")
      let guessed = model.rows.contains { if case .honest(_, .notHeld, _) = $0 { true } else { false } }
      #expect(!guessed, "\(phase): never \"isn't in History\" over Not available")
      guard at > 0, case .say(_, let text, _, _) = model.rows[at - 1] else {
        Issue.record("\(phase): the bubble does not stand before the state: \(model.rows)")
        continue
      }
      #expect(text == "Run the tests")
    }
  }

  @Test("no session held, the service starting, restarting or rebuilding: both lines, at work, before Thinking…")
  func notAvailableComing() {
    for phase in ["starting", "restarting", "rebuilding", "a-phase-not-heard-of"] {
      let model = Self.model(
        reading: Self.reading(session: nil), spark: Self.spark(live: Self.run, working: true), pending: [Self.sent],
        history: .of(phase: phase))
      #expect(model.hold == nil, "\(phase)")
      let kinds = model.rows.suffix(3).map(\.key)
      #expect(kinds.count == 3 && kinds[1] == "unavailable" && kinds[2] == "tail", "\(phase): \(model.rows)")
      #expect(model.rows.first { $0.key == "unavailable" } == Self.notAvailable(coming: true), "\(phase)")
      guard case .thinking? = model.rows.last else {
        Issue.record("\(phase): Thinking… is not the foot: \(model.rows)")
        continue
      }
    }
  }

  @Test("never while the service serves, before a status is heard, over a hello, with the desktop away, or a chain held")
  func notAvailableNotDrawn() {
    let chainless = Self.reading(session: nil)
    let serving = Self.model(reading: chainless, pending: [Self.sent], history: .serving)
    let unheard = Self.model(reading: chainless, pending: [Self.sent], history: nil)
    #expect(serving.rows == unheard.rows, "an ordinary first turn either way")
    #expect(!serving.rows.contains { $0.key == "unavailable" })
    let judged = serving.rows.contains { if case .honest(_, .notHeld, _) = $0 { true } else { false } }
    #expect(judged, "while the service serves the run's unbound line is judged as written")
    let hello = Self.model(
      reading: chainless, spark: Self.spark(new: true, live: Self.run), history: .resting)
    #expect(!hello.rows.contains { $0.key == "unavailable" }, "a spark that has not worked has no conversation yet")
    let away = Self.model(reading: chainless, standing: .silent, pending: [Self.sent], history: .resting)
    #expect(away.away && !away.rows.contains { $0.key == "unavailable" }, "the away line says why")
    // a session named: the chain's own holds stand, as before
    let named = Self.model(feed: Self.held(), history: .resting)
    #expect(named.hold == nil && !named.rows.contains { $0.key == "unavailable" })
    #expect(Self.model(history: .coming).hold == .reading(line: "Reading Vela's conversation…"))
  }
}
