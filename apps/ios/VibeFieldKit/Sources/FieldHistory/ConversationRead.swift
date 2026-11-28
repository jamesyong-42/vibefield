import CoreGraphics
import FieldProduct
import Foundation
import RosettaClient

// HR-V7 (2026-11-27; S11 as amended, S7, S7.4, S17 item 3; HR-D10, HR-D16, HR-R10, HR-R11; DESIGN.md §8 "The phone's
// Chat", the thread) — ONE SESSION OF A SPARK'S CONVERSATION, READ BY ITS TURNS on the phone, by History's own road:
// a grant from the phone's home for the session (`index.openTicket`, the same ticket the phone's History asks), then a
// direct read of the keeping desktop's History service through rosetta's Swift client. The session's newest twenty
// turns arrive with the socket live (`subscribeTurns`), then each changed or new turn; an older page is read below
// what is held with the same watermark; a stretch's rows, a picture, a video's first frame and the video itself are
// read when the view asks. The grant is renewed before it ends and once when a read answers `expired`; it never
// reaches a log (every line here is a fixed word).
//
// What the read says goes to its sink as frames of the thread's feed (`ChatThreadFeed`): a snapshot (with
// `withheld`, a session still being read is never an empty one), a turn, Catching up… (the service reads again),
// too old to read by turns (`TurnsUnsupportedError` from a read, `onUnsupported` from the socket), or a refusal that
// ends it. The read never falls back to another road (HR-D16).
//
// The read's effects go through `ConversationSource`, which rosetta's client fills in the app (`opened(_:plane:)`)
// and a test fills directly.

/// What a conversation read asks of rosetta for one session.
@MainActor
public protocol ConversationSource: AnyObject {
  func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription
  func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage
  /// A stretch's rows, the newest page first and oldest first within it; `cursor` reads the page before one.
  func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
    -> TimelinePage
  func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data
  func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage
  func playable(_ asset: AssetRef) throws -> PlayableMember
  /// A fresh grant for later requests and reconnects: true when it was set.
  func renew() async -> Bool
  /// The source's network ends: every read under it ends.
  func close()
}

@MainActor
public protocol ConversationSubscription: AnyObject {
  func close()
}

extension TurnsSubscription: ConversationSubscription {}

/// Why a session's read could not be had. `said` is a fixed word, the only one a log line carries and never one the
/// thread says. The thread says only `fieldd`, the words of a grant fieldd refused (HR-V7, 2026-11-28; DESIGN.md §8
/// "The thread's states"); every other refusal is Not available with Try again.
public enum ConversationRefusal: Error, Equatable, Sendable {
  /// the phone has no road to the desktop now (the mesh is down, its socket did not answer)
  case away
  /// the home answered with no ticket this build can read
  case noTicket
  /// the desktop's History service gives no pages (no REST address in its ticket)
  case noPages
  /// fieldd refused the session's grant (its direct read off or not built, its doors not published, no egress, or
  /// any other refusal), in its own words; never logged
  case ticket(String)

  public var said: String {
    switch self {
    case .away: "the desktop does not answer"
    case .noTicket: "no grant for this session"
    case .noPages: "the desktop's History gives no pages"
    case .ticket: "the home refused this session's grant"
    }
  }

  /// fieldd's own words for a grant it refused; none for every other refusal, and none when it gave none.
  public var fieldd: String? {
    if case .ticket(let message) = self, !message.isEmpty { return message }
    return nil
  }
}

/// The frames a session's read gives the thread's feed.
public struct ConversationSink {
  public let snapshot: @MainActor (_ turns: [ChatThreadTurn], _ moreBefore: Bool, _ withheld: Bool) -> Void
  public let turn: @MainActor (ChatThreadTurn) -> Void
  public let older: @MainActor (_ turns: [ChatThreadTurn], _ moreBefore: Bool) -> Void
  public let catchingUp: @MainActor () -> Void
  public let unsupported: @MainActor () -> Void
  public let refused: @MainActor (ConversationRefusal) -> Void
  /// the socket is live again after a drop, with no snapshot to say so: Catching up… ends
  public let live: @MainActor () -> Void
  /// each held turn as rosetta gave it, for the view's replies and media (`ConversationTurns`)
  public let raw: @MainActor (ConversationTurn) -> Void

  public init(
    snapshot: @escaping @MainActor ([ChatThreadTurn], Bool, Bool) -> Void,
    turn: @escaping @MainActor (ChatThreadTurn) -> Void,
    older: @escaping @MainActor ([ChatThreadTurn], Bool) -> Void,
    catchingUp: @escaping @MainActor () -> Void, unsupported: @escaping @MainActor () -> Void,
    refused: @escaping @MainActor (ConversationRefusal) -> Void, live: @escaping @MainActor () -> Void = {},
    raw: @escaping @MainActor (ConversationTurn) -> Void = { _ in }
  ) {
    self.snapshot = snapshot
    self.turn = turn
    self.older = older
    self.catchingUp = catchingUp
    self.unsupported = unsupported
    self.refused = refused
    self.live = live
    self.raw = raw
  }
}

/// One session of the conversation, read by its turns, from its open to its close.
@MainActor
public final class ConversationRead {
  /// The newest turns a read holds at its open, and the most an older page asks (S7.5's default).
  public static let pageTurns = 20
  /// The most a picture's rendition may weigh, History's own bounds (vfp-6b, 2026-11-28): a tile of several, and
  /// one picture drawn whole.
  public static let tileBytes = HistoryDirectRead.tileBytes
  public static let previewBytes = HistoryDirectRead.previewBytes

  public let sessionId: String
  private let open: @MainActor (String) async -> Result<any ConversationSource, ConversationRefusal>
  private let sink: ConversationSink
  private let log: @MainActor (String) -> Void
  private let renewEvery: Duration
  private var source: (any ConversationSource)?
  private var subscription: (any ConversationSubscription)?
  private var renewal: Task<Void, Never>?
  private var watermark: String?
  private var oldest: Int64?
  /// the socket has given the session (a snapshot, or its live word): a drop after it is said as catching up
  private var connected = false
  /// Catching up… was said and no snapshot has followed: the socket's live word ends it
  private var catching = false
  private var closed = false

  /// `open` gives the read its source (in the app `ConversationRead.opened(_:plane:)`); `renewEvery` how often the
  /// grant is renewed while the read lives.
  public init(
    sessionId: String,
    open: @escaping @MainActor (String) async -> Result<any ConversationSource, ConversationRefusal>,
    sink: ConversationSink, renewEvery: Duration? = nil, log: @escaping @MainActor (String) -> Void = { _ in }
  ) {
    self.sessionId = sessionId
    self.open = open
    self.sink = sink
    self.renewEvery = renewEvery ?? .milliseconds(HistoryReads.directRenewMs)
    self.log = log
  }

  /// Open the read: its source, then the turns' socket. A refusal is said to the sink, and the read stays closed.
  public func start() async {
    guard source == nil, !closed else { return }
    switch await open(sessionId) {
    case .failure(let refusal):
      guard !closed else { return }
      log("conversation read: \(refusal.said)")
      sink.refused(refusal)
    case .success(let made):
      guard !closed else {
        made.close()
        return
      }
      source = made
      subscription = made.subscribe(sessionId, limit: Self.pageTurns, handlers: handlers())
      startRenewal()
    }
  }

  private func handlers() -> TurnsSubscriptionHandlers {
    TurnsSubscriptionHandlers(
      onSnapshot: { [weak self] frame in
        self?.snapshot(frame.turns, watermark: frame.watermark, moreBefore: frame.moreBefore, withheld: frame.withheld)
      },
      onTurn: { [weak self] turn in self?.changed(turn) },
      onReset: { [weak self] in self?.reset() },
      onStatus: { [weak self] status in self?.heard(status) },
      onError: { [weak self] error in self?.log("conversation read: \(error.code.rawValue)") },
      onUnsupported: { [weak self] in self?.unsupported() })
  }

  private func snapshot(_ turns: [ConversationTurn], watermark: String, moreBefore: Bool, withheld: Bool) {
    guard !closed else { return }
    connected = true
    catching = false
    self.watermark = watermark
    oldest = turns.first?.firstOrdinal
    turns.forEach(sink.raw)
    sink.snapshot(turns.compactMap(ConversationTurns.facts), moreBefore, withheld)
  }

  private func changed(_ turn: ConversationTurn) {
    guard !closed, let facts = ConversationTurns.facts(turn) else { return }
    if oldest == nil { oldest = turn.firstOrdinal }
    sink.raw(turn)
    sink.turn(facts)
  }

  /// The session was rewritten, or the socket dialled again: what is held stays until the next snapshot (HR-D5).
  private func reset() {
    guard !closed else { return }
    catching = true
    sink.catchingUp()
  }

  /// The socket's word. Once it has given the session, any word but live says Catching up… (HR-D5; the shared view's
  /// feed, `statused`): the socket dropped and dials again (History's service restarts, or the road to it broke), or
  /// the session is read again. What is held stays; the next snapshot or turn is live again (HR-V7, 2026-11-28).
  private func heard(_ status: SubscriptionStatus) {
    guard !closed else { return }
    switch status {
    case .live:
      connected = true
      // a resume replays its changes unstamped, then says caught up: no snapshot comes, and the live word is all that
      // ends Catching up… (HR-V7, 2026-11-28)
      if catching {
        catching = false
        sink.live()
      }
    case .closed:
      end(.away)
    case .resyncing:
      connected = false
      catching = true
      sink.catchingUp()
    case .connecting, .syncing:
      // the socket's first dial says nothing: nothing was live yet
      guard connected else { return }
      connected = false
      catching = true
      sink.catchingUp()
    }
  }

  private func unsupported() {
    guard !closed else { return }
    log("conversation read: the service reads no turns")
    sink.unsupported()
    shutDown()
  }

  private func end(_ refusal: ConversationRefusal) {
    guard !closed else { return }
    log("conversation read: \(refusal.said)")
    sink.refused(refusal)
    shutDown()
  }

  // MARK: The grant's life

  private func startRenewal() {
    let every = renewEvery
    renewal = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: every)
        guard !Task.isCancelled, let self, let source = self.source, !self.closed else { return }
        if await !source.renew() { self.log("conversation read: the grant was not renewed") }
      }
    }
  }

  /// A read's call, renewed once and asked again when it answers `expired`.
  private func renewing<T>(_ call: @MainActor (any ConversationSource) async throws -> T) async throws -> T {
    guard let source, !closed else { throw CancellationError() }
    do {
      return try await call(source)
    } catch let refusal as RosettaError where Self.isExpired(refusal) {
      guard await source.renew(), !closed else { throw refusal }
      return try await call(source)
    }
  }

  private static func isExpired(_ error: RosettaError) -> Bool {
    if case .unauthorized(let reason, _) = error { return reason == .expired }
    return false
  }

  // MARK: What the view asks

  /// The page before the oldest turn held, with the snapshot's watermark: true when one was read. A watermark the
  /// session no longer has reads nothing here: the socket's next snapshot gives the session as it is.
  @discardableResult
  public func older() async -> Bool {
    guard let watermark, let before = oldest else { return false }
    do {
      let page = try await renewing { source in
        try await source.turns(self.sessionId, limit: Self.pageTurns, before: before, watermark: watermark)
      }
      guard !closed else { return false }
      if let first = page.turns.first?.firstOrdinal { oldest = first }
      page.turns.forEach(sink.raw)
      sink.older(page.turns.compactMap(ConversationTurns.facts), page.moreBefore)
      return true
    } catch is TurnsUnsupportedError {
      unsupported()
      return false
    } catch {
      log("conversation read: an older page was not read")
      return false
    }
  }

  /// One page of a stretch's rows (`turnRows`), narrowed to its ordinals: what the view opens in place. The first
  /// page is the stretch's newest rows (S7.4: oldest first within it); its cursor, when it has one, reads the page
  /// before it, which the view's "Earlier steps" asks for (HR-V7, 2026-11-28).
  public func rows(turn key: String, first: Int64?, last: Int64?, cursor: String? = nil) async throws -> TimelinePage {
    try await renewing { source in
      try await source.turnRows(self.sessionId, key: key, first: first, last: last, cursor: cursor)
    }
  }

  /// A picture's rendition, its bytes no more than `maxBytes`.
  public func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data {
    try await renewing { source in try await source.picture(asset, variant: variant, maxBytes: maxBytes) }
  }

  /// A video's first frame, drawn on the phone from a few small ranged reads.
  public func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage {
    try await renewing { source in try await source.firstFrame(asset, maximumSize: maximumSize) }
  }

  /// A video to play in place: kept by the view while it plays, cancelled when its row leaves.
  public func playable(_ asset: AssetRef) throws -> PlayableMember {
    guard let source, !closed else { throw CancellationError() }
    return try source.playable(asset)
  }

  /// The read closes: its socket, its renewal and its network end.
  public func close() {
    guard !closed else { return }
    shutDown()
  }

  private func shutDown() {
    closed = true
    renewal?.cancel()
    renewal = nil
    subscription?.close()
    subscription = nil
    source?.close()
    source = nil
  }
}

// MARK: - The road in the app

extension ConversationRead {
  /// The source of one session's read in the app: the grant from the phone's home (`index.openTicket`, as the phone's
  /// History asks it), the phone's network, and rosetta's client at the ticket's address with the grant. Each road
  /// that is not there is said as its refusal.
  public static func opened(
    _ sessionId: String, plane: HistoryDirectPlane
  ) async -> Result<any ConversationSource, ConversationRefusal> {
    let answer: FieldProduct.JSONValue
    do {
      answer = try await plane.ticket(sessionId)
    } catch {
      // fieldd's refusal keeps its words for the thread to say (HR-V7, 2026-11-28); anything else is no ticket
      guard let refusal = error as? FieldProductError else { return .failure(.noTicket) }
      return .failure(.ticket(refusal.message))
    }
    guard let ticket = try? IndexOpenTicket(json: answer) else { return .failure(.noTicket) }
    guard let base = ticket.restUrl else { return .failure(.noPages) }
    guard let provider = await plane.session(), let session = try? await makeSession(provider) else {
      return .failure(.away)
    }
    let client = RosettaClient(
      baseURL: base, session: session, credential: .grant(ticket.grant), sockets: plane.sockets)
    return .success(
      DirectConversationSource(client: client, session: session) { try await plane.ticket(sessionId) })
  }

  /// A network of the read's own with no cache: rosettad's answers are immutable, and pictures are kept in one
  /// bounded memory (item 362g, as History's direct read does).
  nonisolated static func makeSession(_ provider: HistoryDirectPlane.SessionProvider) async throws -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    return try await provider(configuration)
  }
}

/// One renewal of a grant at a time, shared by every ask that comes while it is on its way (HR-V7, 2026-11-28;
/// S11 item 5 as amended: a host for which a renewal is costly shares one among the GETs in flight). A renewal is a
/// round trip through the phone's home that mints a grant, so the reads that answer `expired` at one expiry (a
/// stretch's tiles, a video's ranged reads, the periodic renewal) make ONE ask and each awaits its answer. An ask that
/// comes after it ended starts the next. The shared renewal never takes a caller's cancellation.
@MainActor
final class ConversationRenewal {
  private let renew: @MainActor () async -> Bool
  private var flight: (id: Int, task: Task<Bool, Never>)?
  private var flights = 0

  init(_ renew: @escaping @MainActor () async -> Bool) {
    self.renew = renew
  }

  /// The renewal on its way, or a new one: true when a fresh grant was set.
  func callAsFunction() async -> Bool {
    if let flight { return await flight.task.value }
    flights += 1
    let id = flights
    let renew = self.renew
    let task = Task { @MainActor [weak self] () -> Bool in
      let renewed = await renew()
      if self?.flight?.id == id { self?.flight = nil }
      return renewed
    }
    flight = (id, task)
    return await task.value
  }
}

/// rosetta's client as a conversation read's source.
@MainActor
final class DirectConversationSource: ConversationSource {
  private let client: RosettaClient
  private let session: URLSession
  private let ticket: @MainActor () async throws -> FieldProduct.JSONValue
  /// every renewal of the read's grant: the periodic one, a GET's that answered `expired`, the media loader's
  private lazy var shared = ConversationRenewal { [weak self] in await self?.renewOnce() ?? false }

  init(
    client: RosettaClient, session: URLSession, ticket: @escaping @MainActor () async throws -> FieldProduct.JSONValue
  ) {
    self.client = client
    self.session = session
    self.ticket = ticket
  }

  func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription {
    client.subscribeTurns(sessionId, limit: limit, handlers: handlers)
  }

  func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage {
    try await client.turns(sessionId, limit: limit, before: before, watermark: watermark)
  }

  func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
    -> TimelinePage
  {
    try await client.turnRows(sessionId, key: key, first: first, last: last, cursor: cursor)
  }

  func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data {
    try await client.image(asset, variant: variant, maxBytes: maxBytes).bytes
  }

  func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage {
    try await client.firstFrame(asset, maximumSize: maximumSize, renew: renewal)
  }

  func playable(_ asset: AssetRef) throws -> PlayableMember {
    try client.playableMember(asset, renew: renewal)
  }

  /// The media loader's renewal: one fresh grant for a ranged read that answered `expired`, shared as every renewal is.
  private var renewal: @Sendable () async -> Bool {
    { [weak self] in await self?.renew() ?? false }
  }

  /// A fresh grant for later requests and reconnects, shared with every ask while it is on its way.
  func renew() async -> Bool {
    await shared()
  }

  /// One round trip through the home for a fresh grant, set on the client.
  private func renewOnce() async -> Bool {
    do {
      let fresh = try IndexOpenTicket(json: try await ticket())
      client.setCredential(.grant(fresh.grant))
      return true
    } catch {
      return false
    }
  }

  func close() {
    session.finishTasksAndInvalidate()
  }
}

#if DEBUG || VF_TESTFLIGHT
  // MARK: - The road under the demo door

  extension ConversationRead {
    /// HR-V7 (vfp-6b, 2026-11-28) — one session's read under Chat's demo door (`-vf-mock`): the turns a thread golden
    /// holds of the session (`input.turns`, S7's `ConversationTurn` as History's service sends it), answered whole
    /// when the socket opens, with no older page. Nothing is dialled: a stretch's rows answer none, and a picture or a
    /// video is refused, so the view says it couldn't load it. Turns the build cannot read are said as no pages.
    public static func fixture(_ turns: FieldProduct.JSONValue) -> Result<any ConversationSource, ConversationRefusal> {
      guard let data = try? turns.encoded(), let held = try? JSONDecoder().decode([ConversationTurn].self, from: data)
      else { return .failure(.noPages) }
      return .success(FixtureConversationSource(turns: held))
    }
  }

  /// The demo door's source: what it holds, said once at the subscribe.
  @MainActor
  final class FixtureConversationSource: ConversationSource {
    final class Socket: ConversationSubscription {
      func close() {}
    }

    private let held: [ConversationTurn]

    init(turns: [ConversationTurn]) { held = turns }

    func subscribe(_ sessionId: String, limit: Int, handlers: TurnsSubscriptionHandlers) -> any ConversationSubscription {
      let turns = Array(held.suffix(limit))
      let more = held.count > turns.count
      // after the read holds its socket, as a socket's first frame arrives
      Task { @MainActor in handlers.onSnapshot?((turns, "fixture", more, false)) }
      return Socket()
    }

    func turns(_ sessionId: String, limit: Int, before: Int64, watermark: String) async throws -> TurnPage {
      throw CancellationError()
    }

    func turnRows(_ sessionId: String, key: String, first: Int64?, last: Int64?, cursor: String?) async throws
      -> TimelinePage
    {
      TimelinePage(entries: [], watermark: "fixture", cursor: nil)
    }

    func picture(_ asset: AssetRef, variant: ImageVariant, maxBytes: Int) async throws -> Data {
      throw CancellationError()
    }

    func firstFrame(_ asset: AssetRef, maximumSize: CGSize) async throws -> CGImage { throw CancellationError() }

    func playable(_ asset: AssetRef) throws -> PlayableMember { throw CancellationError() }

    func renew() async -> Bool { true }

    func close() {}
  }
#endif
