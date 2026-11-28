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
  private(set) var rowAsks: [(key: String, first: Int64?, last: Int64?, cursor: String?)] = []
  /// what each stretch's rows ask answers, in order; none left: an empty page
  var rowPages: [TimelinePage] = []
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

  func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
    -> TimelinePage
  {
    rowAsks.append((key, first, last, cursor))
    guard !rowPages.isEmpty else { return TimelinePage(entries: [], watermark: "w1", cursor: nil) }
    return rowPages.removeFirst()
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

/// A source whose pictures each answer `expired` once, and whose renewal is shared as the app's is
/// (`ConversationRenewal`): each grant is counted, and the first is answered only once `expecting` pictures have asked,
/// so every read that answers `expired` at that expiry meets it on its way. No clock is read.
@MainActor
final class ExpiringSource: ConversationSource {
  final class Subscription: ConversationSubscription {
    func close() {}
  }

  private(set) var tickets = 0
  private(set) var asks: [String] = []
  private let expecting: Int
  private var expired: Set<String> = []
  private var shared: ConversationRenewal?
  private var allAsked: CheckedContinuation<Void, Never>?

  init(expecting: Int) { self.expecting = expecting }

  /// One grant asked of the home: counted, answered once every expected picture has asked.
  private func grant() async -> Bool {
    tickets += 1
    if asks.count < expecting { await withCheckedContinuation { allAsked = $0 } }
    return true
  }

  func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription {
    Subscription()
  }

  func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage {
    throw CancellationError()
  }

  func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
    -> TimelinePage
  {
    TimelinePage(entries: [], watermark: "w1", cursor: nil)
  }

  func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data {
    asks.append(asset.digest)
    if asks.count == expecting {
      allAsked?.resume()
      allAsked = nil
    }
    guard expired.contains(asset.digest) else {
      expired.insert(asset.digest)
      throw RosettaError.unauthorized(reason: .expired, message: "the grant expired")
    }
    return Data(asset.digest.utf8)
  }

  func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage { throw CancellationError() }

  func playable(_ asset: AssetRef) throws -> PlayableMember { throw CancellationError() }

  func renew() async -> Bool {
    let shared = self.shared ?? ConversationRenewal { [weak self] in await self?.grant() ?? false }
    self.shared = shared
    return await shared()
  }

  func close() {}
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
      live: { [weak self] in self?.frames.append("live") },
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
      refused: { [weak self] refusal in self?.feed.refused("s1", refusal.said) },
      live: { [weak self] in self?.feed.live("s1") })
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
      live: {
        one.live()
        other.live()
      },
      raw: { turn in
        one.raw(turn)
        other.raw(turn)
      })
  }
}

/// The home's grants for one session, counted. While `holding`, an answer waits for `release()`, so a renewal asked
/// while another is on its way meets it in flight; `firstAsk()` waits until an ask reached the home. No clock is read.
@MainActor
final class CountingTickets {
  private(set) var asked = 0
  private var holding = true
  private var gate: CheckedContinuation<Void, Never>?
  private var heard: CheckedContinuation<Void, Never>?

  func answer() async throws -> FieldProduct.JSONValue {
    asked += 1
    let grant = "grant-\(asked)"
    heard?.resume()
    heard = nil
    if holding { await withCheckedContinuation { gate = $0 } }
    return .object([
      "device": .string("dev-1"),
      "endpoints": .object([
        "sessionUrl": .string("ws://desk.test:9424/ws/sessions/s1"), "restUrl": .string("http://desk.test:9424"),
      ]),
      "grant": .string(grant),
      "expiresAt": .int(1_790_000_060_000),
    ])
  }

  /// Until an ask reached the home.
  func firstAsk() async {
    guard asked == 0 else { return }
    await withCheckedContinuation { heard = $0 }
  }

  /// The held answer goes, and every later one is answered at once.
  func release() {
    holding = false
    gate?.resume()
    gate = nil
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
    #expect(said.frames == ["turn t3 open", "catching up", "catching up"])
    // the socket's live word ends Catching up… (HR-V7, 2026-11-28; this expected none before the live frame existed)
    handlers.onStatus?(.live)
    #expect(said.frames == ["turn t3 open", "catching up", "catching up", "live"])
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

  @Test("a drop in which nothing changed: no snapshot comes, the socket is live again, and Catching up… ends")
  func dropWithNothingChanged() async throws {
    let source = ScriptedConversationSource()
    let said = ConversationFrames()
    let fed = ConversationFed()
    let read = ConversationRead(
      sessionId: "s1", open: { _ in .success(source) }, sink: ConversationSink.both(said.sink, fed.sink),
      renewEvery: .seconds(3_600))
    await read.start()
    let handlers = try #require(source.handlers)
    handlers.onSnapshot?(([conversationWireTurn("t1", first: 10, at: 1)], "w1", false, false))
    handlers.onStatus?(.live)
    #expect(said.frames.last == "snapshot [\"t1\"] more false withheld false", "a first live says nothing more")
    handlers.onStatus?(.connecting)
    #expect(fed.feed.reads["s1"] == .catchingUp)
    handlers.onStatus?(.syncing)
    // a resume replays its changes unstamped, then caught_up: the socket is live and no snapshot came
    handlers.onStatus?(.live)
    #expect(said.frames.suffix(2) == ["catching up", "live"])
    #expect(fed.feed.reads["s1"] == .live && fed.feed.turns["s1"]?.map(\.key) == ["t1"])
    // live again says nothing more
    handlers.onStatus?(.live)
    #expect(said.frames.filter { $0 == "live" }.count == 1)
    withExtendedLifetime(read) {}
  }

  @Test("a drop on a session History still withholds: the socket live again leaves it withheld, never live and empty")
  func dropOnAWithheldSession() async throws {
    let source = ScriptedConversationSource()
    let fed = ConversationFed()
    let read = ConversationRead(
      sessionId: "s1", open: { _ in .success(source) }, sink: fed.sink, renewEvery: .seconds(3_600))
    await read.start()
    let handlers = try #require(source.handlers)
    handlers.onSnapshot?(([], "w1", false, true))
    handlers.onStatus?(.live)
    #expect(fed.feed.reads["s1"] == .withheld)
    handlers.onStatus?(.connecting)
    #expect(fed.feed.reads["s1"] == .catchingUp)
    handlers.onStatus?(.syncing)
    // rosetta answers a resume whose ring gap is empty with caught_up alone, withheld session or not
    handlers.onStatus?(.live)
    #expect(fed.feed.reads["s1"] == .withheld, "History still withholds it: not live, not an empty session")
    #expect(!fed.feed.answeredEmpty("s1"))
    withExtendedLifetime(read) {}
  }

  @Test("one renewal for the GETs in flight at one expiry: each asks it, one grant is asked of the home")
  func oneRenewalInFlight() async throws {
    let plane = CountingTickets()
    let client = RosettaClient(
      baseURL: try #require(URL(string: "http://desk.test:9424")), session: URLSession(configuration: .ephemeral),
      credential: .grant("grant-0"))
    let source = DirectConversationSource(client: client, session: URLSession(configuration: .ephemeral)) {
      try await plane.answer()
    }
    // six asks at one expiry, each on the main actor in turn: the first starts the renewal, the five after it meet it
    // on its way (the renewal's own task runs after them), and the home answers once all six wait
    let asks = (0..<6).map { _ in Task { @MainActor in await source.renew() } }
    await plane.firstAsk()
    plane.release()
    var renewed: [Bool] = []
    for ask in asks { renewed.append(await ask.value) }
    #expect(renewed == Array(repeating: true, count: 6))
    #expect(plane.asked == 1, "one ticket for the six")
    #expect(client.credential == .grant("grant-1"))
    // a later expiry asks again
    #expect(await source.renew())
    #expect(plane.asked == 2 && client.credential == .grant("grant-2"))
  }

  @Test("six pictures whose reads answer `expired` at one expiry: one grant is asked, and each is read again")
  func picturesShareOneRenewal() async throws {
    let source = ExpiringSource(expecting: 6)
    let read = ConversationRead(
      sessionId: "s1", open: { _ in .success(source) }, sink: ConversationFrames().sink, renewEvery: .seconds(3_600))
    await read.start()
    let assets = (0..<6).map { index in
      AssetRef(
        url: "/api/assets/\(index).png", digest: String(repeating: "\(index)", count: 64), mediaType: "image/png",
        byteLen: 3)
    }
    var read6: [Data] = []
    try await withThrowingTaskGroup(of: Data.self) { group in
      for asset in assets { group.addTask { try await read.picture(asset, variant: .tile, maxBytes: 100) } }
      for try await one in group { read6.append(one) }
    }
    #expect(read6.count == 6)
    #expect(source.tickets == 1, "one renewal for the six")
    #expect(source.asks.count == 12, "each picture asked, then asked again once")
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
    #expect(ConversationRefusal.ticket(words).fieldd == words, "the thread says fieldd's own words")
    #expect(ConversationRefusal.ticket("").fieldd == nil, "no words of fieldd's: the phone's log word is never said")
    #expect(ConversationRefusal.noPages.fieldd == nil)
    #expect(ConversationRefusal.away.fieldd == nil && ConversationRefusal.noTicket.fieldd == nil)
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

  @Test("a stretch's rows are read by its turn and ordinals, the page before by its cursor; a picture; a close ends it")
  func asks() async throws {
    let source = ScriptedConversationSource()
    let read = reader(source, ConversationFrames())
    await read.start()
    source.rowPages = [
      TimelinePage(entries: [], watermark: "w1", cursor: "c-older"),
      TimelinePage(entries: [], watermark: "w1", cursor: nil),
    ]
    let newest = try await read.rows(turn: "t1", first: 11, last: 14)
    #expect(source.rowAsks.map(\.key) == ["t1"] && source.rowAsks.first?.first == 11 && source.rowAsks.first?.last == 14)
    // the newest page first, with no cursor; its cursor reads the page before it (HR-V7, 2026-11-28)
    #expect(source.rowAsks.first?.cursor == nil && newest.cursor == "c-older")
    let before = try await read.rows(turn: "t1", first: 11, last: 14, cursor: "c-older")
    #expect(source.rowAsks.last?.cursor == "c-older" && before.cursor == nil)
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
