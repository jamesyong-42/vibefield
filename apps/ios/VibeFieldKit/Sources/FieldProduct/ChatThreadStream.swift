import Foundation

// HR-V5b (vfp-9, 2026-11-28; S18 as amended 2026-11-28; DESIGN.md §8 "The phone's Chat", "A reply as it arrives",
// HR-D10, HR-D11 (a)) — A REPLY AS IT ARRIVES, on the phone: the Mac's `chat/thread-stream.ts`, ported line for line
// and held to the handoff golden it writes (`chat-thread-stream.golden.json`, ChatThreadStreamTests). Pure. While the
// spark writes a reply, fieldd streams its text so far down the record's own socket (`partial`, never stored, never a
// line of the file); the phone draws it at the thread's foot as it grows, and when the reply lands from History's
// service it takes the growing one's place in the same moment. The two are never both drawn.
//
// - What the reader holds (`ChatStreamHeld`, by run): each run's newest frame, a newer `message` included, and when
//   its stream was cleared (`partial-clear`: its turn or its run ended). A cleared stream leaves
//   `ChatThreadStreams.lingerMs` later.
// - The handoff (`ChatStreamPreview`): a message's baseline is the session and the newest reply's ordinal of the
//   view's newest turn (`ChatStreamLatest`) in the render that first holds it, or none when no view is drawn or it told
//   no newest turn. In every render, against THAT render's newest turn (`previewShown`): a turn of another session
//   (none included) that holds no reply yet takes the message (drawn, and its baseline from then on); one of another
//   session that holds a reply hides it; in the baseline's session it is drawn until a reply past the baseline lands;
//   with no newest turn it is drawn; `lingerMs` after its stream was cleared it leaves. A message the handoff hid is
//   never drawn again; only a newer message of its run is judged afresh. The frame's turn and index are not read.
// - The thread draws the newest frame among the runs it holds.

/// One run's streamed reply, as the reader holds it.
public struct ChatStreamFrame: Sendable, Equatable {
  public let run: String
  public let message: String
  public let turn: String?
  public let turnAt: String
  /// the message's place among its turn's distinct messages
  public let index: Int64
  /// the whole text so far
  public let text: String
  public let at: String
  /// epoch ms the run's stream was cleared (`partial-clear`); nil while it streams
  public var clearedAt: Int64?

  public init(_ partial: SparkTranscriptPartial, clearedAt: Int64? = nil) {
    run = partial.run
    message = partial.message
    turn = partial.turn
    turnAt = partial.turnAt
    index = partial.index
    text = partial.text
    at = partial.at
    self.clearedAt = clearedAt
  }

  /// The same frame, its other facts aside (`sameHeld` on the Mac).
  func sameHeld(_ other: ChatStreamFrame) -> Bool {
    text == other.text && at == other.at && clearedAt == other.clearedAt && index == other.index
      && turn == other.turn && turnAt == other.turnAt
  }
}

/// What the reader holds of the streamed replies, by run.
public typealias ChatStreamHeld = [String: ChatStreamFrame]

/// What the handoff reads of the view's newest turn: its session, its newest reply's ordinal, and how many replies it
/// holds (S10.2's `ConversationLatest`).
public struct ChatStreamLatest: Sendable, Equatable {
  public let sessionId: String
  public let lastReplyOrdinal: Int64?
  public let replies: Int

  public init(sessionId: String, lastReplyOrdinal: Int64?, replies: Int = 0) {
    self.sessionId = sessionId
    self.lastReplyOrdinal = lastReplyOrdinal
    self.replies = replies
  }
}

/// The view's newest turn when a message's first frame was held, or the newest turn of a new session that took it.
public struct ChatStreamBaseline: Sendable, Equatable {
  public let sessionId: String?
  public let lastReplyOrdinal: Int64?

  public init(_ latest: ChatStreamLatest?) {
    sessionId = latest?.sessionId
    lastReplyOrdinal = latest?.lastReplyOrdinal
  }
}

/// A held stream with the baseline of its message, and whether the handoff has hidden it (for good).
public struct ChatStreamPreview: Sendable, Equatable {
  public let frame: ChatStreamFrame
  public let baseline: ChatStreamBaseline
  public let hidden: Bool

  public init(frame: ChatStreamFrame, baseline: ChatStreamBaseline, hidden: Bool) {
    self.frame = frame
    self.baseline = baseline
    self.hidden = hidden
  }

  public var run: String { frame.run }
  public var text: String { frame.text }
}

/// What the thread holds of the streamed replies, by run: each with its message's baseline.
public typealias ChatStreamPreviews = [String: ChatStreamPreview]

public enum ChatThreadStreams {
  /// How long a growing reply stays drawn after its stream was cleared while its row has not landed (S18: 2 s,
  /// the Mac's `PREVIEW_LINGER_MS`).
  public static let lingerMs: Int64 = 2_000

  /// A frame heard: the newest for its run, replacing the older one (a newer message included); it streams again.
  public static func heard(_ held: ChatStreamHeld, _ partial: SparkTranscriptPartial) -> ChatStreamHeld {
    var next = held
    next[partial.run] = ChatStreamFrame(partial)
    return next
  }

  /// A run's stream cleared at `now`: what it holds stays `lingerMs` more. A run that holds none: unchanged.
  public static func cleared(_ held: ChatStreamHeld, run: String, now: Int64) -> ChatStreamHeld {
    guard var was = held[run], was.clearedAt == nil else { return held }
    was.clearedAt = now
    var next = held
    next[run] = was
    return next
  }

  /// Every run's stream cleared at once at `now`: the record's socket dropped.
  public static func clearedAll(_ held: ChatStreamHeld, now: Int64) -> ChatStreamHeld {
    held.keys.reduce(held) { next, run in cleared(next, run: run, now: now) }
  }

  /// What is held at `now`: a stream cleared `lingerMs` ago or more has left.
  public static func at(_ held: ChatStreamHeld, now: Int64) -> ChatStreamHeld {
    held.filter { _, frame in frame.clearedAt.map { now - $0 < lingerMs } ?? true }
  }

  /// How long until the first cleared stream held at `now` leaves (at least 1 ms), or nil when none is held.
  public static func lingerLeft(_ held: ChatStreamHeld, now: Int64) -> Int64? {
    held.values.compactMap(\.clearedAt).map { max(1, $0 + lingerMs - now) }.min()
  }

  /// What the handoff keeps of a message after a render that read the view's newest turn `latest` (S18 as amended
  /// 2026-11-28): a new session that holds no reply yet takes it as its baseline, a reply that hides it hides it for
  /// good, and anything else leaves it as it was.
  static func handoffAfter(
    _ baseline: ChatStreamBaseline, hidden: Bool, _ latest: ChatStreamLatest?
  ) -> (baseline: ChatStreamBaseline, hidden: Bool) {
    guard !hidden, let latest else { return (baseline, hidden) }
    if latest.sessionId != baseline.sessionId {
      return latest.lastReplyOrdinal == nil ? (ChatStreamBaseline(latest), false) : (baseline, true)
    }
    return replyPast(latest.lastReplyOrdinal, baseline) ? (baseline, true) : (baseline, hidden)
  }

  /// Whether the newest reply's ordinal is past the baseline's: a baseline's none is passed by any reply.
  static func replyPast(_ ordinal: Int64?, _ baseline: ChatStreamBaseline) -> Bool {
    guard let ordinal else { return false }
    return baseline.lastReplyOrdinal.map { ordinal > $0 } ?? true
  }

  /// The thread's previews after what the reader holds changed, or the view's newest turn did: a run's message keeps
  /// what the handoff kept of it, judged again against `latest`; a new message takes `latest` as its baseline; a run no
  /// longer held leaves.
  public static func previewsOf(
    _ held: ChatStreamHeld, _ previous: ChatStreamPreviews, _ latest: ChatStreamLatest?
  ) -> ChatStreamPreviews {
    var next: ChatStreamPreviews = [:]
    for (run, frame) in held {
      let kept = previous[run].flatMap { $0.frame.message == frame.message ? $0 : nil }
      let handoff = handoffAfter(
        kept?.baseline ?? ChatStreamBaseline(latest), hidden: kept?.hidden ?? false, latest)
      next[run] = ChatStreamPreview(frame: frame, baseline: handoff.baseline, hidden: handoff.hidden)
    }
    return next
  }

  /// Whether `preview` is drawn in the render that reads the view's newest turn `latest` at `now` (S18 as amended
  /// 2026-11-28, its rules (1) to (5)), judged against that render's own newest turn.
  public static func previewShown(_ preview: ChatStreamPreview, _ latest: ChatStreamLatest?, now: Int64) -> Bool {
    // (5) its stream cleared 2 s ago or more; and a message the handoff hid is never drawn again
    if let cleared = preview.frame.clearedAt, now - cleared >= lingerMs { return false }
    if preview.hidden { return false }
    // (4) no newest turn: no view is drawn, or it told none
    guard let latest else { return true }
    // (1) a new session with no reply yet takes the message; (2) one that holds a reply: the conversation moved on
    if latest.sessionId != preview.baseline.sessionId { return latest.lastReplyOrdinal == nil }
    // (3) a reply past the baseline: rosetta's row has landed, and the render that draws it draws no preview
    return !replyPast(latest.lastReplyOrdinal, preview.baseline)
  }

  /// The growing reply the thread draws in this render: the newest frame of the runs held, when it is shown.
  public static func previewOf(
    _ previews: ChatStreamPreviews, _ latest: ChatStreamLatest?, now: Int64
  ) -> ChatStreamPreview? {
    // the newest by its time; of two at one time, the run whose name sorts first, so a tie never turns on a
    // dictionary's order (the Mac keeps the run its map met first)
    let newest = previews.values.max { a, b in
      let at = SparkEntries.time(a.frame.at)
      let bt = SparkEntries.time(b.frame.at)
      return at != bt ? at < bt : a.run > b.run
    }
    guard let newest, previewShown(newest, latest, now: now) else { return nil }
    return newest
  }
}
