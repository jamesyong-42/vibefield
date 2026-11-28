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
  public init(
    open: @escaping @MainActor (String) async -> Result<any ConversationSource, ConversationRefusal>,
    log: @escaping @MainActor (String) -> Void = { _ in }
  ) {
    self.open = open
    self.log = log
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

  /// Try again: every session of the chain whose read was refused or found too old is read again.
  public func retry() {
    guard !closed else { return }
    for session in chain {
      switch feed.reads[session] {
      case .refused?, .unsupported?:
        reads[session]?.close()
        reads[session] = nil
        start(session)
      default:
        break
      }
    }
  }

  /// The read of `session`, while it is open: its stretches' rows, its pictures, its videos.
  public func read(_ session: String) -> ConversationRead? { reads[session] }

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
      },
      turn: { [weak self] turn in self?.feed.changed(session, turn) },
      older: { [weak self] turns, moreBefore in self?.feed.older(session, turns: turns, moreBefore: moreBefore) },
      catchingUp: { [weak self] in self?.feed.catchingUp(session) },
      unsupported: { [weak self] in
        self?.feed.unsupported(session)
        self?.reads[session] = nil
      },
      refused: { [weak self] refusal in
        self?.feed.refused(session, refusal.said)
        self?.reads[session] = nil
      },
      raw: { [weak self] turn in self?.held[session, default: [:]][turn.key] = turn })
  }
}
