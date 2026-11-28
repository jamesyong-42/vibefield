import CoreGraphics
import FieldProduct
import Foundation
import Observation
import RosettaClient

// HR-V7 (2026-11-27; S17 item 3, S11, HR-R11; DESIGN.md §8 "The phone's Chat", the thread) — THE CHAIN'S READS. A
// spark's conversation is the chain of History's sessions its record's spine names (`ChatThreadRules.spine`), oldest
// first; each session is read by its own `ConversationRead`, with a grant of its own (one lease a session). The chain
// reads its newest session first, live; an older one only when the reader reaches the top of what is held (an older
// page of the oldest session read first, then the next older session); at most three reads at once
// (`ChatThreadFeed.openAtOnce`). Every frame goes to the thread's feed (`ChatThreadFeed`), which the thread's model
// folds into rows and holds; rosetta's own turns are kept beside it for the view's replies and media. A refusal is
// kept for its session alone, and what the others hold is still drawn. A session that leaves the chain closes its
// read; leaving the thread closes them all.

/// A page of a stretch's rows, oldest first, as the thread's rules read a row; `cursor` names the rows before it.
public struct ConversationRows: Sendable, Equatable {
  public let rows: [FieldProduct.JSONValue]
  public let cursor: String?

  public init(rows: [FieldProduct.JSONValue], cursor: String?) {
    self.rows = rows
    self.cursor = cursor
  }
}

@MainActor
@Observable
public final class ConversationChain {
  /// what the reads have given, by session
  public private(set) var feed = ChatThreadFeed()
  /// the chain as the spine names it now, oldest first
  public private(set) var chain: [String] = []
  /// rosetta's own turns as held, by session and key: each reply's words and each stretch's media for the view
  public private(set) var held: [String: [String: ConversationTurn]] = [:]

  @ObservationIgnored private var reads: [String: ConversationRead] = [:]
  @ObservationIgnored private let open: @MainActor (String) async -> Result<any ConversationSource, ConversationRefusal>
  @ObservationIgnored private let log: @MainActor (String) -> Void
  @ObservationIgnored private var closed = false

  /// `open` gives each session's read its source (in the app `{ await ConversationRead.opened($0, plane: plane) }`).
  /// `holding`: a chain the thread closed (its door changed, or it was left and opened again), whose turns this one
  /// holds and draws while it asks each session again (vfp-6b, 2026-11-28; PC-L4).
  public init(
    open: @escaping @MainActor (String) async -> Result<any ConversationSource, ConversationRefusal>,
    log: @escaping @MainActor (String) -> Void = { _ in }, holding previous: ConversationChain? = nil
  ) {
    self.open = open
    self.log = log
    if let previous {
      feed = previous.feed.heldAgain()
      held = previous.held
    }
  }

  /// The spine's chain now. A session that left it closes its read; the newest is read first.
  public func follow(_ next: [String]) {
    guard !closed else { return }
    chain = next
    let kept = Set(next)
    for (session, read) in reads where !kept.contains(session) {
      read.close()
      reads[session] = nil
      feed.closed(session)
    }
    ask(atTop: false)
  }

  /// The reader reached the top of what is held: an older page of the oldest session read, while it has one; else
  /// the next older session of the chain.
  public func reachedTop() async {
    guard !closed else { return }
    if let oldest = chain.first(where: { feed.reads[$0] != nil }), feed.moreBefore[oldest] == true,
      let read = reads[oldest]
    {
      await read.older()
      return
    }
    ask(atTop: true)
  }

  /// Try again: every session of the chain whose read was refused, could not be had or was found too old is read again.
  public func retry() {
    guard !closed else { return }
    for session in chain {
      switch feed.reads[session] {
      case .refused?, .unsupported?, .unavailable?:
        reads[session]?.close()
        reads[session] = nil
        start(session)
      default:
        break
      }
    }
  }

  /// The conversation's newest turn, as the handoff of a reply as it arrives reads it (HR-V5b, vfp-9, 2026-11-28; S18;
  /// the shared view's `latestNow`): from the chain's newest session down, the newest turn held; a session that holds
  /// none and is still read, or could not be read, tells none; one read whole with no turn is passed. None while the
  /// chain is empty: no view is drawn.
  public var latest: ChatStreamLatest? {
    for session in chain.reversed() {
      guard let newest = feed.turns[session]?.last else {
        switch feed.reads[session] {
        case .live?, .kept?: continue
        default: return nil
        }
      }
      return held[session]?[newest.key].map { ConversationTurns.latest(session, $0) }
    }
    return nil
  }

  /// The read of `session`, while it is open: its stretches' rows, its pictures, its videos.
  public func read(_ session: String) -> ConversationRead? { reads[session] }

  // MARK: What the thread's view asks (vfp-6b, 2026-11-28; DESIGN.md §8 "The phone's Chat", pictures and videos)
  // In the chain's own words, so the view names no type of rosetta's: a reply's words and a stretch's media from the
  // turns held, and a stretch's rows, a picture, a first frame and a video by the session's open read.

  /// A reply's words as History's projection reads them; nil while its turn is not held.
  public func reply(session: String, turn: String, row: String) -> String? {
    held[session]?[turn].flatMap { ConversationTurns.replies($0)[row] }
  }

  /// A stretch's pictures and videos, in order, by its first ordinal (the flow's run row's `first`).
  public func media(session: String, turn: String, first: Double) -> [ConversationMedia] {
    guard let raw = held[session]?[turn], first.rounded() == first, abs(first) < 1e15 else { return [] }
    return ConversationTurns.media(raw)[Int64(first)] ?? []
  }

  /// A page of a stretch's rows, opened in place, as the thread's rules read a row (`ChatThreadRules.rowWords`): the
  /// newest page first, then, with the page's `cursor`, the one before it (HR-V7, 2026-11-28).
  public func rows(
    session: String, turn: String, first: Double, last: Double, cursor: String? = nil
  ) async throws -> ConversationRows {
    let read = try liveRead(session)
    let page = try await read.rows(turn: turn, first: Self.ordinal(first), last: Self.ordinal(last), cursor: cursor)
    return ConversationRows(rows: page.entries.map(ConversationTurns.row), cursor: page.cursor)
  }

  /// A picture's bytes: a tile of several (`tile`), else the one picture drawn whole, each within History's bound.
  public func picture(session: String, _ media: ConversationMedia, tile: Bool) async throws -> Data {
    let read = try liveRead(session)
    return try await read.picture(
      media.asset, variant: tile ? .tile2x : .preview,
      maxBytes: tile ? ConversationRead.tileBytes : ConversationRead.previewBytes)
  }

  /// A video's first frame, drawn on the phone from a few small ranged reads.
  public func firstFrame(session: String, _ media: ConversationMedia, maximumSize: CGSize) async throws -> CGImage {
    try await liveRead(session).firstFrame(media.asset, maximumSize: maximumSize)
  }

  /// A video to play in place: the view keeps it while it plays and cancels it when its row leaves.
  public func video(session: String, _ media: ConversationMedia) throws -> ConversationVideo {
    ConversationVideo(try liveRead(session).playable(media.asset))
  }

  private func liveRead(_ session: String) throws -> ConversationRead {
    guard let read = reads[session], !closed else { throw ConversationRefusal.away }
    return read
  }

  private static func ordinal(_ value: Double) -> Int64? {
    value.rounded() == value && abs(value) < 1e15 ? Int64(value) : nil
  }

  /// The thread leaves: every read closes; what is held stays for its next open.
  public func close() {
    closed = true
    for (session, read) in reads {
      read.close()
      feed.closed(session)
    }
    reads = [:]
  }

  /// The next read the feed's rule names: the newest first; one older session at the top.
  private func ask(atTop: Bool) {
    guard let next = feed.next(chain: chain, atTop: atTop) else { return }
    start(next)
  }

  private func start(_ session: String) {
    feed.asked(session)
    let read = ConversationRead(sessionId: session, open: open, sink: sink(session), log: log)
    reads[session] = read
    Task { await read.start() }
  }

  private func sink(_ session: String) -> ConversationSink {
    ConversationSink(
      snapshot: { [weak self] turns, moreBefore, withheld in
        self?.feed.snapshot(session, turns: turns, moreBefore: moreBefore, withheld: withheld)
        // a newest session read with no turn asks the next older one (`ChatThreadFeed.next`; HR-V7, 2026-11-28)
        self?.ask(atTop: false)
      },
      turn: { [weak self] turn in self?.feed.changed(session, turn) },
      older: { [weak self] turns, moreBefore in self?.feed.older(session, turns: turns, moreBefore: moreBefore) },
      catchingUp: { [weak self] in self?.feed.catchingUp(session) },
      unsupported: { [weak self] in
        self?.feed.unsupported(session)
        self?.reads[session] = nil
      },
      refused: { [weak self] refusal in
        // the thread says fieldd's own words for a grant fieldd refused, and for nothing else: the phone's own log
        // words never reach the screen (HR-V7, 2026-11-28); any other refusal is a read Try again asks again
        if let words = refusal.fieldd {
          self?.feed.refused(session, words)
        } else {
          self?.feed.unavailable(session)
        }
        self?.reads[session] = nil
      },
      live: { [weak self] in self?.feed.live(session) },
      raw: { [weak self] turn in self?.held[session, default: [:]][turn.key] = turn })
  }
}
