import Foundation
import Testing

@testable import FieldProduct

/// HR-V5b (vfp-9, 2026-11-28; S18 as amended 2026-11-28) — a reply as it arrives on the phone is the Mac's. The handoff
/// golden is written by field-app's own handoff (`packages/field-app/test/chat-thread-goldens.test.ts`, from
/// `streamHeard`, `streamCleared`, `streamAt`, `streamPreviewsOf` and `streamPreviewOf` alone) and copied here byte for
/// byte (`pnpm check:ios-fixtures`): each case's steps, each a time, a frame of the record's socket heard then (or
/// none), the view's newest turn then (or none), and what the thread's foot draws. The phone's port walks each step as
/// the writer does and must draw what the Mac draws, step for step. No key path and no `try` inside an #expect.
@Suite("HR-V5b — a reply as it arrives on the phone is the Mac's: the handoff golden")
struct ChatThreadStreamTests {
  /// Every case the S18 Fixtures row names (as amended 2026-11-28): the golden holds each, and the phone walks each.
  static let cases = [
    "grows-then-lands", "cleared-lingers", "another-session", "late-opener", "newest-run", "new-session", "no-view",
    "second-message-early",
  ]

  @Test("the golden holds every case S18 names, and the linger is the Mac's")
  func holdsEveryCase() throws {
    let golden = try Self.golden()
    let names = try #require(golden["cases"]?.arrayValue).compactMap { $0["name"]?.stringValue }
    #expect(names == Self.cases)
    let linger = golden["lingerMs"]?.intValue
    #expect(linger == ChatThreadStreams.lingerMs)
  }

  @Test("each case, step by step: the thread's foot draws what the Mac's draws", arguments: cases)
  func steps(_ name: String) throws {
    let golden = try Self.golden()
    let found = try #require(golden["cases"]?.arrayValue).first { $0["name"]?.stringValue == name }
    let steps = try #require(found?["steps"]?.arrayValue)
    var held: ChatStreamHeld = [:]
    var previews: ChatStreamPreviews = [:]
    for (index, step) in steps.enumerated() {
      let at = try #require(step["at"]?.stringValue)
      let now = SparkEntries.time(at)
      if let heard = step["heard"], !heard.isNull {
        switch try SparkTranscriptFrame(json: heard) {
        case .partial(let partial): held = ChatThreadStreams.heard(held, partial)
        case .partialClear(let run): held = ChatThreadStreams.cleared(held, run: run, now: now)
        default: Issue.record("\(name) step \(index): a frame of another kind")
        }
      }
      held = ChatThreadStreams.at(held, now: now)
      let latest = try Self.latest(step["latest"])
      previews = ChatThreadStreams.previewsOf(held, previews, latest)
      let drawn = ChatThreadStreams.previewOf(previews, latest, now: now)
      let said: JSONValue = drawn.map { .object(["run": .string($0.run), "text": .string($0.text)]) } ?? .null
      let wanted = step["draws"] ?? .null
      #expect(said == wanted, "\(name) step \(index) at \(at): the phone draws \(said)")
    }
  }

  @Test("a frame replaces its run's older one, a newer message included; a clear lingers 2 s, then it leaves")
  func heldAndCleared() {
    let first = Self.partial("msg_01", "The badge", at: "2026-11-27T10:00:01.000Z")
    let second = Self.partial("msg_02", "Then the scrubber", at: "2026-11-27T10:00:02.000Z")
    var held = ChatThreadStreams.heard([:], first)
    held = ChatThreadStreams.heard(held, second)
    #expect(held.count == 1 && held["r1"]?.message == "msg_02" && held["r1"]?.text == "Then the scrubber")
    // a clear of a run that holds none changes nothing
    #expect(ChatThreadStreams.cleared(held, run: "r9", now: 5_000) == held)
    let cleared = ChatThreadStreams.cleared(held, run: "r1", now: 5_000)
    #expect(cleared["r1"]?.clearedAt == 5_000)
    // a second clear keeps the first one's time
    #expect(ChatThreadStreams.cleared(cleared, run: "r1", now: 6_000)["r1"]?.clearedAt == 5_000)
    #expect(ChatThreadStreams.lingerLeft(cleared, now: 5_500) == 1_500)
    #expect(ChatThreadStreams.at(cleared, now: 6_999).count == 1)
    #expect(ChatThreadStreams.at(cleared, now: 7_000).isEmpty)
    // a frame after the clear streams again
    #expect(ChatThreadStreams.heard(cleared, second)["r1"]?.clearedAt == nil)
    // every run cleared at once (the socket dropped)
    let two = ChatThreadStreams.heard(held, Self.partial("msg_09", "Other", at: "2026-11-27T10:00:03.000Z", run: "r2"))
    let all = ChatThreadStreams.clearedAll(two, now: 8_000)
    #expect(all.values.allSatisfy { $0.clearedAt == 8_000 })
  }

  @Test("the rules, each alone: none, the same session, another session with and without a reply, a hidden one")
  func rules() {
    let frame = ChatStreamFrame(Self.partial("msg_01", "The badge", at: "2026-11-27T10:00:01.000Z"))
    let s1 = ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: 845)
    let preview = ChatStreamPreview(frame: frame, baseline: ChatStreamBaseline(s1), hidden: false)
    // (4) no newest turn: drawn
    #expect(ChatThreadStreams.previewShown(preview, nil, now: 0))
    // (3) the same session: drawn until a reply past the baseline lands
    #expect(ChatThreadStreams.previewShown(preview, s1, now: 0))
    #expect(!ChatThreadStreams.previewShown(preview, ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: 846), now: 0))
    // (1) another session with no reply yet takes it; (2) one with a reply hides it
    #expect(ChatThreadStreams.previewShown(preview, ChatStreamLatest(sessionId: "s2", lastReplyOrdinal: nil), now: 0))
    #expect(!ChatThreadStreams.previewShown(preview, ChatStreamLatest(sessionId: "s2", lastReplyOrdinal: 3), now: 0))
    // a baseline of none is passed by any reply
    let none = ChatStreamPreview(frame: frame, baseline: ChatStreamBaseline(nil), hidden: false)
    #expect(!ChatThreadStreams.previewShown(none, ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: 1), now: 0))
    #expect(ChatThreadStreams.previewShown(none, ChatStreamLatest(sessionId: "s1", lastReplyOrdinal: nil), now: 0))
    // a message the handoff hid is never drawn again
    let hidden = ChatStreamPreview(frame: frame, baseline: ChatStreamBaseline(s1), hidden: true)
    #expect(!ChatThreadStreams.previewShown(hidden, nil, now: 0))
    // (5) 2 s after its clear it leaves
    var cleared = frame
    cleared.clearedAt = 10_000
    let lingering = ChatStreamPreview(frame: cleared, baseline: ChatStreamBaseline(s1), hidden: false)
    #expect(ChatThreadStreams.previewShown(lingering, s1, now: 11_999))
    #expect(!ChatThreadStreams.previewShown(lingering, s1, now: 12_000))
  }

  // MARK: - Reading the golden

  static func golden() throws -> JSONValue {
    guard
      let url = Bundle.module.url(
        forResource: "chat-thread-stream.golden", withExtension: "json", subdirectory: "Fixtures/chat-thread")
    else { throw Fixture.FixtureError.missing("chat-thread-stream.golden") }
    return try JSONValue.parse(try Data(contentsOf: url))
  }

  static func latest(_ json: JSONValue?) throws -> ChatStreamLatest? {
    guard let json, !json.isNull else { return nil }
    let session = try #require(json["sessionId"]?.stringValue)
    return ChatStreamLatest(sessionId: session, lastReplyOrdinal: json["lastReplyOrdinal"]?.intValue)
  }

  static func partial(_ message: String, _ text: String, at: String, run: String = "r1") -> SparkTranscriptPartial {
    SparkTranscriptPartial(
      run: run, message: message, turn: "t9", turnAt: "2026-11-27T10:00:00.000Z", index: 0, text: text, at: at)
  }
}
