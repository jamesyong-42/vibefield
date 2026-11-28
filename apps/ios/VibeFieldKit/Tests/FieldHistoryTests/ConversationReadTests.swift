import CoreGraphics
import FieldProduct
import Foundation
import RosettaClient
import Testing

@testable import FieldHistory

// HR-V7 (2026-11-27; S11 as amended, S7, S7.4) — one session of a spark's conversation read by its turns. rosetta's
// wire is written inline in Swift, as HistoryDirectReadTests does; the read's effects go through a scripted source
// (`ConversationSource`), so no socket and no network is needed. No key path and no `try` inside an #expect.

typealias ConversationWire = RosettaJSON

/// A turn as rosetta sends it (S7.2), the fields the rules read.
func conversationWireTurn(
  _ key: String, session: String = "s1", first: Int64, at: Int64, state: String = "finished", parts: [ConversationWire] = []
) -> ConversationTurn {
  let json: ConversationWire = .object([
    "key": .string(key), "session_id": .string(session), "first_ordinal": .int(first),
    "last_ordinal": .int(first + 1), "prompt": .null, "parts": .array(parts), "parts_omitted": .int(0),
    "first_at": .int(at), "last_at": .int(at + 1_000), "outcome": .object(["state": .string(state)]),
  ])
  // swiftlint:disable:next force_try
  return try! ConversationTurn(json: json)
}

/// A source whose every effect is scripted and recorded.
@MainActor
final class ScriptedConversationSource: ConversationSource {
  final class Subscription: ConversationSubscription {
    private(set) var closed = false
    func close() { closed = true }
  }

  private(set) var subscribed: [(session: String, limit: Int)] = []
  private(set) var handlers: TurnsSubscriptionHandlers?
  private(set) var subscription = Subscription()
  private(set) var pages: [(before: Int64, watermark: String)] = []
  private(set) var rowAsks: [(key: String, first: Int64?, last: Int64?)] = []
  private(set) var renewals = 0
  private(set) var closed = false
  /// what each older-page ask answers, in order
  var answers: [Result<TurnPage, any Error>] = []
  var renews = true

  func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription {
    subscribed.append((sessionId, limit))
    self.handlers = handlers
    return subscription
  }

  func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage {
    pages.append((before, watermark))
    guard !answers.isEmpty else { throw CancellationError() }
    return try answers.removeFirst().get()
  }

  func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?) async throws -> TimelinePage {
    rowAsks.append((key, first, last))
    return TimelinePage(entries: [], watermark: "w1", cursor: nil)
  }

  func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data { Data([1, 2, 3]) }

  func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage { throw CancellationError() }

  func playable(_ asset: AssetRef) throws -> PlayableMember { throw CancellationError() }

  func renew() async -> Bool {
    renewals += 1
    return renews
  }

  func close() { closed = true }
}

/// What a read said to its sink, in order, as words a test compares.
@MainActor
final class ConversationFrames {
  private(set) var frames: [String] = []
  private(set) var raw: [String] = []

  var sink: ConversationSink {
    ConversationSink(
      snapshot: { [weak self] turns, more, withheld in
        self?.frames.append("snapshot \(turns.map(\.key)) more \(more) withheld \(withheld)")
      },
      turn: { [weak self] turn in self?.frames.append("turn \(turn.key) \(turn.state)") },
      older: { [weak self] turns, more in self?.frames.append("older \(turns.map(\.key)) more \(more)") },
      catchingUp: { [weak self] in self?.frames.append("catching up") },
      unsupported: { [weak self] in self?.frames.append("unsupported") },
      refused: { [weak self] refusal in self?.frames.append("refused \(refusal.said)") },
      raw: { [weak self] turn in self?.raw.append(turn.key) })
  }
}

/// What a read said, taken into the thread's own feed: what the thread holds as the frames arrive.
@MainActor
final class ConversationFed {
  private(set) var feed = ChatThreadFeed()

  var sink: ConversationSink {
    ConversationSink(
      snapshot: { [weak self] turns, more, withheld in
        self?.feed.snapshot("s1", turns: turns, moreBefore: more, withheld: withheld)
      },
      turn: { [weak self] turn in self?.feed.changed("s1", turn) },
      older: { [weak self] turns, more in self?.feed.older("s1", turns: turns, moreBefore: more) },
      catchingUp: { [weak self] in self?.feed.catchingUp("s1") },
      unsupported: { [weak self] in self?.feed.unsupported("s1") },
      refused: { [weak self] refusal in self?.feed.refused("s1", refusal.said) })
  }
}

extension ConversationSink {
  /// Every frame said to both sinks, in order.
  @MainActor
  static func both(_ one: ConversationSink, _ other: ConversationSink) -> ConversationSink {
    ConversationSink(
      snapshot: { turns, more, withheld in
        one.snapshot(turns, more, withheld)
        other.snapshot(turns, more, withheld)
      },
      turn: { turn in
        one.turn(turn)
        other.turn(turn)
      },
      older: { turns, more in
        one.older(turns, more)
        other.older(turns, more)
      },
      catchingUp: {
        one.catchingUp()
        other.catchingUp()
      },
      unsupported: {
        one.unsupported()
        other.unsupported()
      },
      refused: { refusal in
        one.refused(refusal)
        other.refused(refusal)
      },
      raw: { turn in
        one.raw(turn)
        other.raw(turn)
      })
  }
}

@MainActor
private func reader(
  _ source: ScriptedConversationSource, _ said: ConversationFrames, logs: ConversationLogLines? = nil
) -> ConversationRead {
  ConversationRead(
    sessionId: "s1", open: { _ in .success(source) }, sink: said.sink, renewEvery: .seconds(3_600),
    log: { line in logs?.add(line) })
}

@MainActor
final class ConversationLogLines {
  private(set) var all: [String] = []
  func add(_ line: String) { all.append(line) }
}

@Suite("HR-V7 — a session of the conversation read by its turns")
@MainActor
struct ConversationReadTests {
  @Test("the read subscribes for the newest twenty, and its snapshot is the session's turns as the rules read them")
  func snapshot() async throws {
    let source = ScriptedConversationSource()
    let said = ConversationFrames()
    let read = reader(source, said)
    await read.start()
    #expect(source.subscribed.map(\.session) == ["s1"] && source.subscribed.map(\.limit) == [20])
    let handlers = try #require(source.handlers)
    handlers.onSnapshot?(([conversationWireTurn("t1", first: 10, at: 1), conversationWireTurn("t2", first: 20, at: 2)], "w1", true, false))
    #expect(said.frames == ["snapshot [\"t1\", \"t2\"] more true withheld false"])
    #expect(said.raw == ["t1", "t2"], "rosetta's own turns go beside the facts, for the view")
    // withheld: the session is still being read
    handlers.onSnapshot?(([], "w2", false, true))
    #expect(said.frames.last == "snapshot [] more false withheld true")
  }

  @Test("a changed turn, a reset and a resync: the turn as the rules read it, then Catching up…; what is held stays")
  func frames() async throws {
    let source = ScriptedConversationSource()
    let said = ConversationFrames()
    let read = reader(source, said)
    await read.start()
    let handlers = try #require(source.handlers)
    handlers.onTurn?(conversationWireTurn("t3", first: 30, at: 3, state: "open"))
    handlers.onReset?()
    handlers.onStatus?(.resyncing)
    handlers.onStatus?(.live)
    #expect(said.frames == ["turn t3 open", "catching up", "catching up"])
    withExtendedLifetime(read) {}
  }

  @Test("a socket that closes ends the read as away; a service too old to read by turns says so; both close it")
  func endings() async throws {
    let gone = ScriptedConversationSource()
    let said = ConversationFrames()
    let first = reader(gone, said)
    await first.start()
    try #require(gone.handlers).onStatus?(.closed)
    #expect(said.frames == ["refused the desktop does not answer"])
    #expect(gone.subscription.closed && gone.closed)
    let old = ScriptedConversationSource()
    let heard = ConversationFrames()
    let second = reader(old, heard)
    await second.start()
    try #require(old.handlers).onUnsupported?()
    #expect(heard.frames == ["unsupported"])
    #expect(old.subscription.closed && old.closed)
    // nothing more is said after the read ended
    try #require(old.handlers).onTurn?(conversationWireTurn("t9", first: 90, at: 9))
    #expect(heard.frames == ["unsupported"])
    withExtendedLifetime((first, second)) {}
  }

  @Test("the socket drops after the read was live: Catching up… while it dials again, what is held stays, then live")
  func dropAfterLive() async throws {
    let source = ScriptedConversationSource()
    let said = ConversationFrames()
    let fed = ConversationFed()
    let read = ConversationRead(
      sessionId: "s1", open: { _ in .success(source) }, sink: ConversationSink.both(said.sink, fed.sink),
      renewEvery: .seconds(3_600))
    await read.start()
    let handlers = try #require(source.handlers)
    // the socket's first dial says nothing of catching up: nothing was live yet
    handlers.onStatus?(.connecting)
    handlers.onStatus?(.syncing)
    #expect(said.frames.isEmpty)
    handlers.onSnapshot?(([conversationWireTurn("t1", first: 10, at: 1)], "w1", false, false))
    handlers.onStatus?(.live)
    #expect(fed.feed.reads["s1"] == .live)
    // History's service restarts, or the road to it breaks: the subscription dials again
    handlers.onStatus?(.connecting)
    #expect(said.frames.last == "catching up")
    #expect(fed.feed.reads["s1"] == .catchingUp && fed.feed.turns["s1"]?.map(\.key) == ["t1"])
    handlers.onStatus?(.syncing)
    #expect(said.frames.filter { $0 == "catching up" }.count == 1, "said once a drop")
    // back: the next snapshot is the session as it is, live again, and nothing held was dropped between
    handlers.onSnapshot?(
      ([conversationWireTurn("t1", first: 10, at: 1), conversationWireTurn("t2", first: 20, at: 2)], "w2", false, false))
    handlers.onStatus?(.live)
    #expect(fed.feed.reads["s1"] == .live && fed.feed.turns["s1"]?.map(\.key) == ["t1", "t2"])
    withExtendedLifetime(read) {}
  }

  @Test("a source not to be had is said as its refusal, and nothing is subscribed; fieldd's words never reach a log")
  func refusedOpen() async {
    let said = ConversationFrames()
    let lines = ConversationLogLines()
    let words = "studio has not published its doors"
    let read = ConversationRead(
      sessionId: "s1", open: { _ in .failure(.ticket(words)) }, sink: said.sink, log: { lines.add($0) })
    await read.start()
    #expect(said.frames == ["refused the home refused this session's grant"])
    #expect(ConversationRefusal.ticket(words).words == words, "the thread says fieldd's own words")
    #expect(ConversationRefusal.ticket("").words == "the home refused this session's grant")
    #expect(ConversationRefusal.noPages.words == "the desktop's History gives no pages")
    #expect(!lines.all.isEmpty && lines.all.allSatisfy { !$0.contains(words) }, "\(lines.all)")
  }

  @Test("the road in the app: a grant fieldd refuses keeps its words; an answer that is not fieldd's is no ticket")
  func openedRefusals() async {
    func plane(_ refusal: any Error) -> HistoryDirectPlane {
      HistoryDirectPlane(ticket: { _ in throw refusal }, session: { nil })
    }
    let off = FieldProductError(
      kind: "UNAVAILABLE", message: "the desktop's direct read is off",
      details: .object(["service": .string("index"), "state": .string("direct-plane-off")]))
    guard case .failure(let refused) = await ConversationRead.opened("s1", plane: plane(off)) else {
      Issue.record("a refused grant opened a read")
      return
    }
    #expect(refused == .ticket("the desktop's direct read is off"))
    guard case .failure(let other) = await ConversationRead.opened("s1", plane: plane(CancellationError())) else {
      Issue.record("a failed ask opened a read")
      return
    }
    #expect(other == .noTicket)
  }

  @Test("an older page: below the oldest turn held, with the snapshot's watermark; an expired grant renews once")
  func older() async throws {
    let source = ScriptedConversationSource()
    let said = ConversationFrames()
    let read = reader(source, said)
    await read.start()
    #expect(await !read.older(), "nothing held, nothing older")
    try #require(source.handlers).onSnapshot?(([conversationWireTurn("t5", first: 50, at: 5)], "w1", true, false))
    let expired = RosettaError.unauthorized(reason: .expired, message: "the grant expired")
    source.answers = [
      .failure(expired),
      .success(TurnPage(sessionId: "s1", watermark: "w1", turns: [conversationWireTurn("t4", first: 40, at: 4)], moreBefore: false, withheld: false)),
    ]
    #expect(await read.older())
    #expect(source.pages.map(\.before) == [50, 50] && source.pages.map(\.watermark) == ["w1", "w1"])
    #expect(source.renewals == 1)
    #expect(said.frames.last == "older [\"t4\"] more false")
    // the next older page reads below the one just read
    source.answers = [.failure(TurnsUnsupportedError(message: "no turns"))]
    #expect(await !read.older())
    #expect(source.pages.last?.before == 40)
    #expect(said.frames.last == "unsupported")
  }

  @Test("a stretch's rows are read by its turn and ordinals; a picture through the source; a close ends it all")
  func asks() async throws {
    let source = ScriptedConversationSource()
    let read = reader(source, ConversationFrames())
    await read.start()
    _ = try await read.rows(turn: "t1", first: 11, last: 14)
    #expect(source.rowAsks.map(\.key) == ["t1"] && source.rowAsks.first?.first == 11 && source.rowAsks.first?.last == 14)
    let asset = AssetRef(url: "/api/assets/aa.png", digest: String(repeating: "a", count: 64), mediaType: "image/png", byteLen: 3)
    let bytes = try await read.picture(asset, variant: .tile, maxBytes: 10)
    #expect(bytes.count == 3)
    read.close()
    #expect(source.subscription.closed && source.closed)
    await #expect(throws: CancellationError.self) { _ = try await read.rows(turn: "t1", first: nil, last: nil) }
  }

  @Test("no log line carries the grant or a refusal's own words: each is a fixed word or a code")
  func logs() async throws {
    let source = ScriptedConversationSource()
    let lines = ConversationLogLines()
    let said = ConversationFrames()
    let read = reader(source, said, logs: lines)
    await read.start()
    let secret = "grant-0123456789abcdef"
    try #require(source.handlers).onError?(ApiError(code: ErrorCode(rawValue: "forbidden"), message: "bad \(secret)"))
    source.renews = false
    try #require(source.handlers).onSnapshot?(([conversationWireTurn("t5", first: 50, at: 5)], "w1", true, false))
    source.answers = [.failure(RosettaError.request(status: 500, code: nil, message: "path /x?grant=\(secret)"))]
    #expect(await !read.older())
    try #require(source.handlers).onStatus?(.closed)
    #expect(!lines.all.isEmpty)
    #expect(lines.all.allSatisfy { !$0.contains(secret) && !$0.contains("grant=") }, "\(lines.all)")
  }
}
