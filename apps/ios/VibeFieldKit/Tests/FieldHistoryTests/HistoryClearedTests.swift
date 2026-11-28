import FieldProduct
import Foundation
import Testing

@testable import FieldHistory

// HR-V7 (2026-11-27; S4.2, S16 item 6, S6; DESIGN.md §9 "History on the phone") — a cleared bulk leaves the phone.
// History's cache keeps what this phone last read of each desktop. When History on a desktop clears something, its
// `index.status` says when (`clearedAt`, sent to every caller), and at the phone's next contact each session it keeps
// a copy of is asked of that desktop: one that answers NOT_FOUND leaves the phone, once per mark. A kept copy opened
// before then says so under its head. And a failed turn's end says why (rosetta's `turn_ended`, S6's arm).
//
// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).

/// A door whose `index.session` answers per session: held, cleared (NOT_FOUND with fieldd's reason), not found for a
/// reason it does not say (a bare NOT_FOUND), or not answering.
@MainActor
private final class ClearDoor: HistoryDoor {
  enum Answer {
    case held, cleared, notFound, silent
  }

  var status: JSONValue
  var sessions: [String: Answer] = [:]
  private(set) var askedSessions: [String] = []
  private(set) var asked: [String] = []
  /// the open tail's snapshot handler, so a test can land a frame late
  private(set) var snapshot: (@MainActor (JSONValue) -> Void)?

  init(status: JSONValue) { self.status = status }

  func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
    asked.append(method)
    switch method {
    case "index.status":
      return status
    case "index.session":
      let id = params?["sessionId"]?.stringValue ?? ""
      askedSessions.append(id)
      switch sessions[id] ?? .held {
      case .held: return try Fixture.json("index-session.valid")
      case .cleared:
        throw FieldProductError(
          kind: "NOT_FOUND", message: "no such session", details: .object(["reason": .string("cleared")]))
      case .notFound: throw FieldProductError(kind: "NOT_FOUND", message: "no such session")
      case .silent: throw FieldProductError(kind: "UNAVAILABLE", message: "the desktop did not answer")
      }
    case "index.timeline":
      return try Fixture.json("index-timeline.valid")
    default:
      throw FieldProductError(kind: "NOT_FOUND", message: method)
    }
  }

  func tail(
    _ method: String, params: JSONValue?, shape: SubscriptionShape,
    onSnapshot: @escaping @MainActor (JSONValue) -> Void,
    onDelta: @escaping @MainActor (JSONValue) -> Void
  ) async throws -> HistoryTailHandle {
    asked.append(method)
    snapshot = onSnapshot
    return HistoryTailHandle {}
  }

  func close() {}
}

@MainActor
private func settle(_ what: String, timeout: Duration = .seconds(5), _ condition: @MainActor () -> Bool) async {
  let deadline = ContinuousClock.now.advanced(by: timeout)
  while ContinuousClock.now < deadline {
    if condition() { return }
    try? await Task.sleep(for: .milliseconds(5))
  }
  Issue.record("timed out waiting for \(what)")
}

private func scratch() -> URL {
  let url = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("vf-cleared-\(UUID().uuidString)")
  try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url
}

private func document(_ id: String) -> HistoryDocument {
  HistoryDocument(
    id: id, projectId: "p1", title: "Kept \(id)", agentName: "Agent", agent: "claude", branch: "", startedAt: "9:00",
    startDay: "Today", turns: [])
}

/// A cache holding a copy of each session, from `device`.
private func keeping(_ sessions: [String], device: String = "dev-1", in cache: HistoryCache) {
  for id in sessions {
    cache.keep(document(id), key: HistoryCache.Key(device: device, session: id, stamp: "1"))
  }
}

/// The contracts' status golden that says a clear happened, and the mark it says.
private let clearedMark: Int64 = 1_795_674_600_000

@Suite("HR-V7 — a cleared bulk leaves the phone")
struct HistoryClearedTests {
  @Test("the desktop's index says when History last cleared; absent, below 0 or not a whole number says nothing")
  func readsTheMark() throws {
    let golden = try Fixture.json("index-status.cleared")
    let cleared = try IndexStatusResult(json: golden)
    #expect(cleared.clearedAt == clearedMark)
    #expect(!cleared.unknownFields.contains("clearedAt"))
    #expect(cleared.phase == "live")
    let older = try IndexStatusResult(json: try Fixture.json("index-status.valid"))
    #expect(older.clearedAt == nil, "a desktop before HR-V4 says nothing")
    let fields = golden.objectValue ?? [:]
    for value: JSONValue in [.int(-1), .string("1795674600000"), .double(1.5), .null] {
      let status = try IndexStatusResult(json: .object(fields.merging(["clearedAt": value]) { $1 }))
      #expect(status.clearedAt == nil, "clearedAt \(value)")
    }
    let zero = try IndexStatusResult(json: .object(fields.merging(["clearedAt": .int(0)]) { $1 }))
    #expect(zero.clearedAt == 0)
  }

  @Test("a moved mark drops exactly the kept sessions that answer NOT_FOUND, and asks no more for that mark")
  @MainActor
  func dropsTheCleared() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-gone", "s-held", "s-gone-2"], in: cache)
    keeping(["s-gone"], device: "dev-2", in: cache)
    let door = ClearDoor(status: try Fixture.json("index-status.cleared"))
    door.sessions = ["s-gone": .cleared, "s-gone-2": .cleared]
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    await settle("the sweep's mark") { cache.clearedMark(device: "dev-1") == clearedMark }
    #expect(Set(door.askedSessions) == ["s-gone", "s-held", "s-gone-2"])
    #expect(door.askedSessions.count == 3, "each kept session asked once")
    #expect(cache.latestDocument(device: "dev-1", session: "s-gone") == nil)
    #expect(cache.latestDocument(device: "dev-1", session: "s-gone-2") == nil)
    #expect(cache.latestDocument(device: "dev-1", session: "s-held") != nil, "a session still held stays kept")
    #expect(cache.latestDocument(device: "dev-2", session: "s-gone") != nil, "another desktop's copy is its own")
    #expect(cache.keptSessions(device: "dev-1") == ["s-held"])
    #expect(reader.cleared.isEmpty, "nothing was open")
    reader.close()
    // the next contact under the same mark asks nothing
    let again = ClearDoor(status: try Fixture.json("index-status.cleared"))
    let next = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: again, cache: cache)
    next.start()
    await settle("the standing") { again.asked.contains("index.status") }
    try await Task.sleep(for: .milliseconds(100))
    #expect(again.askedSessions.isEmpty)
    next.close()
  }

  @Test("an unmoved mark, and a desktop that says no mark, ask nothing")
  @MainActor
  func unmovedAsksNothing() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-held"], in: cache)
    cache.keepClearedMark(clearedMark, device: "dev-1")
    let door = ClearDoor(status: try Fixture.json("index-status.cleared"))
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    await settle("the standing") { door.asked.contains("index.status") }
    try await Task.sleep(for: .milliseconds(100))
    #expect(door.askedSessions.isEmpty)
    reader.close()
    let fresh = HistoryCache(directory: scratch())
    keeping(["s-held"], in: fresh)
    let older = ClearDoor(status: try Fixture.json("index-status.valid"))
    let before = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: older, cache: fresh)
    before.start()
    await settle("the standing") { older.asked.contains("index.status") }
    try await Task.sleep(for: .milliseconds(100))
    #expect(older.askedSessions.isEmpty)
    #expect(fresh.clearedMark(device: "dev-1") == nil)
    before.close()
  }

  @Test("an ask the desktop does not answer keeps its copy and leaves the mark unkept, so the next contact asks again")
  @MainActor
  func unansweredSweepsAgain() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-gone", "s-silent"], in: cache)
    let door = ClearDoor(status: try Fixture.json("index-status.cleared"))
    door.sessions = ["s-gone": .cleared, "s-silent": .silent]
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    await settle("both asks") { door.askedSessions.count == 2 }
    await settle("the cleared copy gone") { cache.latestDocument(device: "dev-1", session: "s-gone") == nil }
    try await Task.sleep(for: .milliseconds(100))
    #expect(cache.latestDocument(device: "dev-1", session: "s-silent") != nil)
    #expect(cache.clearedMark(device: "dev-1") == nil)
    reader.close()
    let again = ClearDoor(status: try Fixture.json("index-status.cleared"))
    let next = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: again, cache: cache)
    next.start()
    await settle("the mark kept at last") { cache.clearedMark(device: "dev-1") == clearedMark }
    #expect(again.askedSessions == ["s-silent"])
    next.close()
  }

  // Changed in the open (mend of 2026-11-27, S16 as amended): this case held that any NOT_FOUND on open was a clear.
  // A session can answer NOT_FOUND with no clear (one no store selects after the split), so a NOT_FOUND is a clear
  // only when it says so itself: fieldd's details `{reason: "cleared"}`. The way without the reason is
  // `notFoundWithoutTheReason`, below.
  @Test("a kept copy opened before the phone heard: a NOT_FOUND that says cleared draws the line, and the copy goes")
  @MainActor
  func openedCopySaysSo() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-gone"], in: cache)
    // a desktop that says no mark (no sweep runs): the NOT_FOUND on open says the session was cleared
    let door = ClearDoor(status: try Fixture.json("index-status.valid"))
    door.sessions = ["s-gone": .cleared, "s-never": .cleared]
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    await settle("the standing") { door.asked.contains("index.status") }
    try await Task.sleep(for: .milliseconds(100))
    #expect(door.askedSessions.isEmpty, "no mark, no sweep")
    reader.need(.session(device: "dev-1", id: "s-gone"))
    await settle("the cleared line") { reader.cleared.contains("s-gone") }
    let drawn = reader.corpus.document("s-gone")
    #expect(drawn?.title == "Kept s-gone", "the copy stays on screen with the page")
    #expect(cache.latestDocument(device: "dev-1", session: "s-gone") == nil, "and leaves this phone")
    #expect(reader.standing == .connected)
    #expect(
      FieldHistoryModel.sessionCleared(desktop: reader.corpus.desktop)
        == "This session was cleared from History on studio. It leaves this phone now.")
    // a session this phone never kept that answers NOT_FOUND is no clear: nothing is said
    reader.need(.session(device: "dev-1", id: "s-never"))
    await settle("the second ask") { door.askedSessions.contains("s-never") }
    try await Task.sleep(for: .milliseconds(50))
    #expect(!reader.cleared.contains("s-never"))
    // read again from its desktop (it ran there again), it leaves the set
    door.sessions["s-gone"] = .held
    reader.need(.session(device: "dev-1", id: "s-gone"))
    await settle("read again") { !reader.cleared.contains("s-gone") }
    reader.close()
  }

  @Test("a NOT_FOUND on open that does not say cleared keeps today's path, whatever the desktop cleared: drawn and kept")
  @MainActor
  func notFoundWithoutTheReason() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-gone"], in: cache)
    // the desktop has cleared something (its mark swept for already), and this session is not found for a reason it
    // does not say (one no store selects after the split, or a desktop before the reason): no clear
    cache.keepClearedMark(clearedMark, device: "dev-1")
    let door = ClearDoor(status: try Fixture.json("index-status.cleared"))
    door.sessions = ["s-gone": .notFound]
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    await settle("the standing") { door.asked.contains("index.status") }
    try await Task.sleep(for: .milliseconds(100))
    #expect(door.askedSessions.isEmpty, "the mark was swept for already")
    reader.need(.session(device: "dev-1", id: "s-gone"))
    await settle("the refusal") { reader.failure != nil }
    #expect(!reader.cleared.contains("s-gone"), "no cleared line")
    let drawn = reader.corpus.document("s-gone")
    #expect(drawn?.title == "Kept s-gone", "the kept copy is drawn, as before")
    #expect(cache.latestDocument(device: "dev-1", session: "s-gone") != nil, "and stays on this phone")
    #expect(reader.standing == .connected)
    reader.close()
  }

  @Test("a sweep with the session open: it stays on screen with the cleared line, its copy goes, the mark is kept")
  @MainActor
  func sweepWithTheSessionOpen() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-open"], in: cache)
    // the first contact says no clear: the session is opened and read from its desktop
    let door = ClearDoor(status: try Fixture.json("index-status.valid"))
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    reader.need(.session(device: "dev-1", id: "s-open"))
    await settle("the tail") { door.asked.contains("index.session.subscribe") }
    #expect(reader.corpus.document("s-open") != nil)
    // the next contact says History cleared something, and the open session is gone from the desktop
    door.status = try Fixture.json("index-status.cleared")
    door.sessions["s-open"] = .cleared
    reader.start()
    await settle("the sweep's mark") { cache.clearedMark(device: "dev-1") == clearedMark }
    #expect(reader.cleared.contains("s-open"), "the page says it was cleared")
    #expect(reader.corpus.document("s-open") != nil, "and stays on screen with the page")
    #expect(cache.latestDocument(device: "dev-1", session: "s-open") == nil, "its copy left this phone")
    reader.close()
  }

  @Test("a late rebuild of a session that left keeps no copy: a frame landing after the sweep writes nothing back")
  @MainActor
  func lateRebuildKeepsNothing() async throws {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-open"], in: cache)
    let door = ClearDoor(status: try Fixture.json("index-status.valid"))
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door, cache: cache)
    reader.start()
    reader.need(.session(device: "dev-1", id: "s-open"))
    await settle("the tail") { door.snapshot != nil }
    door.status = try Fixture.json("index-status.cleared")
    door.sessions["s-open"] = .cleared
    reader.start()
    await settle("the sweep's mark") { cache.clearedMark(device: "dev-1") == clearedMark }
    #expect(cache.latestDocument(device: "dev-1", session: "s-open") == nil)
    // a tail frame already on its way lands now: the page draws it, the cache does not take it back
    let frame = try #require(try Fixture.json("index-session-tail-open.snapshot")["snapshot"])
    door.snapshot?(frame)
    let rows = reader.corpus.document("s-open")?.turns.count ?? 0
    #expect(rows > 0, "the frame is drawn")
    #expect(cache.latestDocument(device: "dev-1", session: "s-open") == nil, "no copy came back")
    #expect(cache.keptSessions(device: "dev-1").isEmpty)
    reader.close()
  }

  @Test("signing out still clears everything, the sweep's mark included; the mark is never taken for a session")
  func signOutClears() {
    let cache = HistoryCache(directory: scratch())
    keeping(["s-held"], in: cache)
    cache.keepLedger(.mock, device: "dev-1")
    cache.keepClearedMark(clearedMark, device: "dev-1")
    #expect(cache.clearedMark(device: "dev-1") == clearedMark)
    #expect(cache.keptSessions(device: "dev-1") == ["s-held"], "the ledger and the mark are no document")
    #expect(cache.clearedMark(device: "dev-2") == nil)
    cache.clear()
    #expect(cache.clearedMark(device: "dev-1") == nil)
    #expect(cache.keptSessions(device: "dev-1").isEmpty)
    #expect(cache.bytes() == 0)
  }

  @Test("S6 — a failed turn's end says its reason; a stopped or finished one, or an unread reason, says nothing")
  func turnEnded() throws {
    let golden = try Fixture.json("index-timeline-row.turn-ended")
    let row = try #require(HistoryProjection.row(entry: golden))
    #expect(row.kind == "notice" && row.notice == "turn_ended")
    #expect(row.text == "API Error: 529 Overloaded")
    #expect(!row.textClipped)
    let fields = golden.objectValue ?? [:]
    let silent: [(String, [String: JSONValue])] = [
      ("stopped", ["type": .string("turn_ended"), "outcome": .string("stopped"), "reason": .null]),
      ("finished", ["type": .string("turn_ended"), "outcome": .string("finished"), "reason": .null]),
      ("stopped, with words", ["type": .string("turn_ended"), "outcome": .string("stopped"), "reason": .string("x")]),
      ("failed, reason null", ["type": .string("turn_ended"), "outcome": .string("failed"), "reason": .null]),
      ("failed, no reason", ["type": .string("turn_ended"), "outcome": .string("failed")]),
      ("failed, empty reason", ["type": .string("turn_ended"), "outcome": .string("failed"), "reason": .string("")]),
      ("failed, a number", ["type": .string("turn_ended"), "outcome": .string("failed"), "reason": .int(529)]),
      ("an unknown outcome", ["type": .string("turn_ended"), "outcome": .string("cut_off"), "reason": .string("x")]),
      ("no outcome", ["type": .string("turn_ended"), "reason": .string("API Error")]),
    ]
    for (what, notice) in silent {
      let body: JSONValue = .object(["type": .string("notice"), "notice": .object(notice)])
      let entry: JSONValue = .object(fields.merging(["body": body]) { $1 })
      let quiet = HistoryProjection.row(entry: entry)
      #expect(quiet?.notice == "turn_ended", "\(what)")
      #expect(quiet != nil && quiet?.text == nil, "\(what)")
    }
  }
}
