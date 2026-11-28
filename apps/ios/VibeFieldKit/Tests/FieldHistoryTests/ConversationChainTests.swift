import FieldProduct
import Foundation
import RosettaClient
import Testing

@testable import FieldHistory

// HR-V7 (2026-11-27; S17 item 3, S11, HR-R11) — the chain's reads: the newest session first, an older one at the top,
// three at most, a refusal kept for its session alone, a session that leaves the chain closed. Each session's read
// goes through a scripted source (ConversationReadTests' `ScriptedConversationSource`).

@MainActor
private final class Sources {
  private(set) var opened: [String] = []
  private(set) var by: [String: ScriptedConversationSource] = [:]
  var refuse: Set<String> = []
  /// a session's refusal, when it is not the desktop's silence
  var refuseWith: [String: ConversationRefusal] = [:]

  func open(_ session: String) -> Result<any ConversationSource, ConversationRefusal> {
    opened.append(session)
    if let refusal = refuseWith[session] { return .failure(refusal) }
    if refuse.contains(session) { return .failure(.away) }
    let source = ScriptedConversationSource()
    by[session] = source
    return .success(source)
  }
}

@MainActor
private func settle(_ what: String, _ condition: @MainActor () -> Bool) async {
  let deadline = ContinuousClock.now.advanced(by: .seconds(5))
  while ContinuousClock.now < deadline {
    if condition() { return }
    try? await Task.sleep(for: .milliseconds(5))
  }
  Issue.record("timed out waiting for \(what)")
}

@MainActor
private func chain(_ sources: Sources) -> ConversationChain {
  ConversationChain(open: { session in sources.open(session) })
}

@Suite("HR-V7 — the chain's reads")
@MainActor
struct ConversationChainTests {
  @Test("the newest session is read first, alone; its snapshot lands in the feed and its turns beside it")
  func newestFirst() async throws {
    let sources = Sources()
    let reads = chain(sources)
    reads.follow(["s1", "s2", "s3"])
    await settle("the newest read") { sources.by["s3"]?.handlers != nil }
    #expect(sources.opened == ["s3"])
    try #require(sources.by["s3"]?.handlers).onSnapshot?(
      ([conversationWireTurn("t1", session: "s3", first: 10, at: 1)], "w", false, false))
    #expect(reads.feed.turns["s3"]?.map(\.key) == ["t1"] && reads.feed.reads["s3"] == .live)
    #expect(reads.held["s3"]?["t1"] != nil)
  }

  @Test("at the top: an older page of the oldest session read while it has one, then the next older session")
  func atTheTop() async throws {
    let sources = Sources()
    let reads = chain(sources)
    reads.follow(["s1", "s2", "s3"])
    await settle("the newest read") { sources.by["s3"]?.handlers != nil }
    let newest = try #require(sources.by["s3"])
    try #require(newest.handlers).onSnapshot?(
      ([conversationWireTurn("t5", session: "s3", first: 50, at: 5)], "w", true, false))
    newest.answers = [
      .success(
        TurnPage(
          sessionId: "s3", watermark: "w", turns: [conversationWireTurn("t4", session: "s3", first: 40, at: 4)],
          moreBefore: false, withheld: false))
    ]
    await reads.reachedTop()
    #expect(newest.pages.map(\.before) == [50], "the older page first")
    #expect(sources.opened == ["s3"])
    #expect(reads.feed.turns["s3"]?.map(\.key) == ["t4", "t5"])
    await reads.reachedTop()
    await settle("the next older session") { sources.opened.count == 2 }
    #expect(sources.opened == ["s3", "s2"], "then the next older session")
  }

  @Test("three reads at most; a session that leaves the chain closes its read; leaving the thread closes them all")
  func bounded() async throws {
    let sources = Sources()
    let reads = chain(sources)
    reads.follow(["s1", "s2", "s3", "s4"])
    await reads.reachedTop()
    await reads.reachedTop()
    await reads.reachedTop()
    await settle("three opens") { sources.opened.count == 3 }
    try? await Task.sleep(for: .milliseconds(50))
    #expect(sources.opened == ["s4", "s3", "s2"], "the fourth waits")
    await settle("three reads") { sources.by.values.allSatisfy { $0.handlers != nil } && sources.by.count == 3 }
    reads.follow(["s3", "s4"])
    #expect(sources.by["s2"]?.closed == true && sources.by["s2"]?.subscription.closed == true)
    #expect(sources.by["s3"]?.closed == false)
    reads.close()
    #expect(sources.by["s3"]?.closed == true && sources.by["s4"]?.closed == true)
    reads.follow(["s3", "s4", "s5"])
    #expect(sources.opened.count == 3, "a closed chain asks nothing")
  }

  @Test("a refusal is kept for its session alone; Try again reads it again")
  func refusalPerSession() async throws {
    let sources = Sources()
    sources.refuse = ["s2"]
    let reads = chain(sources)
    reads.follow(["s2", "s3"])
    await settle("the newest read") { sources.by["s3"]?.handlers != nil }
    try #require(sources.by["s3"]?.handlers).onSnapshot?(
      ([conversationWireTurn("t1", session: "s3", first: 10, at: 1)], "w", false, false))
    await reads.reachedTop()
    // the phone's own log word never reaches the thread: a desktop that does not answer is a read Try again asks again
    await settle("the refusal") { reads.feed.reads["s2"] == .unavailable }
    #expect(reads.feed.turns["s3"]?.count == 1, "the other session's turns still stand")
    sources.refuse = []
    reads.retry()
    await settle("read again") { sources.by["s2"]?.handlers != nil }
    #expect(sources.opened == ["s3", "s2", "s2"])
  }

  @Test("fieldd's words stand only for a grant fieldd refused; every other refusal is a read Try again asks again")
  func refusalWords() async throws {
    let sources = Sources()
    sources.refuseWith = [
      "s1": .ticket("studio has not published its doors"), "s2": .ticket(""), "s3": .noTicket, "s4": .noPages,
    ]
    let reads = chain(sources)
    for session in ["s1", "s2", "s3", "s4"] {
      reads.follow([session])
      await settle("the refusal of \(session)") { reads.feed.reads[session] != nil && reads.feed.reads[session] != .asked }
    }
    #expect(reads.feed.reads["s1"] == .refused("studio has not published its doors"))
    #expect(reads.feed.reads["s2"] == .unavailable)
    #expect(reads.feed.reads["s3"] == .unavailable)
    #expect(reads.feed.reads["s4"] == .unavailable)
  }

  @Test("a socket that closes under the phone is a read Try again asks again, in no word of the phone's log")
  func closedUnderThePhone() async throws {
    let sources = Sources()
    let reads = chain(sources)
    reads.follow(["s1"])
    await settle("the read") { sources.by["s1"]?.handlers != nil }
    try #require(sources.by["s1"]?.handlers).onStatus?(.closed)
    await settle("the closing") { reads.feed.reads["s1"] == .unavailable }
    reads.retry()
    await settle("read again") { sources.opened.count == 2 }
  }
}
