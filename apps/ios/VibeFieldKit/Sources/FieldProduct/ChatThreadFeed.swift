import Foundation

// HR-V7 (2026-11-27; S20, S11 as amended, S17 item 3; DESIGN.md §8 "The phone's Chat", the thread) — THE THREAD'S FEED.
// Pure: what the reads of the chain's sessions have given, by session, as the thread holds it. The conversation is
// read from the keeping desktop's History service by History's own road, a read for each session of the chain (the
// direct read, vfp-5's `ConversationChain`), and each read's frames are taken here: a session's first page with its
// socket live, a turn changed or begun, an older page, the service catching up, too old to read by turns, or a read
// that could not be had. What the feed holds stays while the service reads again (HR-D5) and while the desktop is
// away (PC-L4). The thread's rows are folded from it by `ChatThreadRules.flow`; the holds by `ChatThreadModels`.
//
// Which session is read next is here too, as a rule: the newest of the chain first, live; an older one only when the
// reader reached the top of what is held; at most `ChatThreadFeed.openAtOnce` reads at once (one lease each, HR-R11).

public struct ChatThreadFeed: Sendable, Equatable {
  /// What a session's read said last.
  public enum Read: Sendable, Equatable {
    /// asked, nothing answered yet
    case asked
    /// its first page held and its socket live
    case live
    /// read and closed: an older session's pages, or a live read the thread let go of
    case kept
    /// the service holds the session behind its first read (S11's `withheld`): it is being read, never empty
    case withheld
    /// the service restarts or reads again: what is held stays (HR-D5)
    case catchingUp
    /// the service is too old to read a conversation by its turns (`TurnsUnsupportedError`)
    case unsupported
    /// the read could not be had, in its words (fieldd's own, for a grant it refused)
    case refused(String)
    /// the read could not be had and the thread has no words of fieldd's for it (the desktop did not answer, no grant
    /// came, no pages): the thread says Not available with Try again, and Try again asks it again (HR-V7, 2026-11-28)
    case unavailable
  }

  /// At most this many reads at once (one lease each, the conversation view's budget).
  public static let openAtOnce = 3

  /// each session's turns as held, oldest first
  public private(set) var turns: [String: [ChatThreadTurn]] = [:]
  /// what each session's read said last; a session never asked has none
  public private(set) var reads: [String: Read] = [:]
  /// whether a session holds turns older than its first held one
  public private(set) var moreBefore: [String: Bool] = [:]
  /// the sessions whose last first page said `withheld` and no turn has changed since: History still holds them behind
  /// their first read, so a socket live again with no snapshot (a resume that replayed nothing) does not make them live
  private var withheldNow: Set<String> = []

  public init() {}

  /// A read of `session` was asked for.
  public mutating func asked(_ session: String) {
    if reads[session] == nil || reads[session] == .kept { reads[session] = .asked }
  }

  /// A session's first page (its newest turns, oldest first, in the service's own order, which the shared view keeps),
  /// its socket live; `withheld`: the service holds the session behind its first read. A first page replaces what was
  /// held of the session: it is the session as it is.
  public mutating func snapshot(_ session: String, turns page: [ChatThreadTurn], moreBefore more: Bool, withheld: Bool) {
    if withheld { withheldNow.insert(session) } else { withheldNow.remove(session) }
    if withheld, page.isEmpty {
      reads[session] = .withheld
      return
    }
    turns[session] = page
    moreBefore[session] = more
    reads[session] = withheld ? .withheld : .live
  }

  /// A turn changed or begun (`turn_changed`): it replaces the held turn of its key where it stands, else it is the
  /// session's newest.
  public mutating func changed(_ session: String, _ turn: ChatThreadTurn) {
    var held = turns[session] ?? []
    if let index = held.firstIndex(where: { $0.key == turn.key }) {
      held[index] = turn
    } else {
      held.append(turn)
    }
    turns[session] = held
    withheldNow.remove(session)
    if reads[session] == .catchingUp || reads[session] == .withheld || reads[session] == .asked {
      reads[session] = .live
    }
  }

  /// An older page (oldest first): its turns the session does not hold stand before what it holds.
  public mutating func older(_ session: String, turns page: [ChatThreadTurn], moreBefore more: Bool) {
    let held = turns[session] ?? []
    let keys = Set(held.map(\.key))
    turns[session] = page.filter { !keys.contains($0.key) } + held
    moreBefore[session] = more
    if reads[session] == nil || reads[session] == .asked { reads[session] = .kept }
  }

  /// The service restarts or reads again: what is held stays, and the thread says Catching up… (HR-D5).
  public mutating func catchingUp(_ session: String) {
    reads[session] = .catchingUp
  }

  /// The service is too old to read a conversation by its turns.
  public mutating func unsupported(_ session: String) {
    reads[session] = .unsupported
  }

  /// The read could not be had, in no words of fieldd's: what is held stays, and Try again asks it again.
  public mutating func unavailable(_ session: String) {
    reads[session] = .unavailable
  }

  /// The socket is live again with no snapshot to say so (a resume that replayed nothing, then caught up): a read that
  /// said Catching up… is live, what is held unchanged; a session History still withholds behind its first read is
  /// withheld again, never live and empty (S11; HR-V7, 2026-11-28).
  public mutating func live(_ session: String) {
    if reads[session] == .catchingUp { reads[session] = withheldNow.contains(session) ? .withheld : .live }
  }

  /// The read could not be had: what is held stays.
  public mutating func refused(_ session: String, _ reason: String) {
    reads[session] = .refused(reason)
  }

  /// The read closed: what is held stays, kept.
  public mutating func closed(_ session: String) {
    guard reads[session] != nil else { return }
    reads[session] = .kept
  }

  /// The feed as a thread holds it while its reads are asked again (vfp-6b, 2026-11-28: the home's door changed, or
  /// the thread opened again): every turn kept, so the thread stands as it last read (PC-L4), and no read standing,
  /// so the rule asks each session again.
  public func heldAgain() -> ChatThreadFeed {
    var held = self
    held.reads = [:]
    held.withheldNow = []
    return held
  }

  /// The turns of the sessions of `chain`, as the flow reads them.
  public func turns(of chain: [String]) -> [String: [ChatThreadTurn]] {
    var out: [String: [ChatThreadTurn]] = [:]
    for session in chain { out[session] = turns[session] }
    return out
  }

  /// Whether a turn of the sessions of `chain` is held.
  public func holds(_ chain: [String]) -> Bool {
    chain.contains { !(turns[$0] ?? []).isEmpty }
  }

  /// The reads of the sessions of `chain`, by session.
  public func reads(of chain: [String]) -> [Read] {
    chain.compactMap { reads[$0] }
  }

  /// Whether `session`'s read answered and holds no turn: History holds the session with nothing in it yet (HR-V7,
  /// 2026-11-28). It is no hold: the thread draws its rows (its top, your sends), and an older session is asked.
  public func answeredEmpty(_ session: String) -> Bool {
    (reads[session] == .live || reads[session] == .kept) && (turns[session] ?? []).isEmpty
  }

  /// The session to ask for next, if any: the chain's newest first; then, once the reader reached the top of what is
  /// held (`atTop`), or while nothing is held and the newest answered with no turn (a run that moved to a session with
  /// nothing in it yet: the reader has no top to reach), the newest older session not yet asked, while fewer than
  /// `openAtOnce` reads are open (asked, live, withheld or catching up). A session refused, unavailable or too old is not asked
  /// again by this rule: Try again does.
  public func next(chain: [String], atTop: Bool) -> String? {
    guard let newest = chain.last else { return nil }
    if reads[newest] == nil { return newest }
    let open = chain.filter { session in
      switch reads[session] {
      case .asked?, .live?, .withheld?, .catchingUp?: true
      default: false
      }
    }.count
    let reached = atTop || (answeredEmpty(newest) && !holds(chain))
    guard reached, open < Self.openAtOnce else { return nil }
    return chain.dropLast().last(where: { reads[$0] == nil })
  }
}
