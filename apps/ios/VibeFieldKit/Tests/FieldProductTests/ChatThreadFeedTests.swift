import Foundation
import Testing

@testable import FieldProduct

/// HR-V7 (2026-11-27; S11 as amended, S17 item 3) — the thread's feed: each read's frames taken by session, what is
/// held kept while the service reads again, and the rule for which session is read next.
@Suite("HR-V7 — the thread's feed: the chain's reads, by session")
struct ChatThreadFeedTests {
  static func turn(_ key: String, _ at: Int64?, state: String = "finished") -> ChatThreadTurn {
    ChatThreadTurn(key: key, firstAt: at, lastAt: at, prompt: nil, parts: [], state: state)
  }

  @Test("a first page is the session as it is, in the service's order; withheld with nothing is being read, never empty")
  func snapshot() {
    var feed = ChatThreadFeed()
    #expect(feed.reads["s1"] == nil && !feed.holds(["s1"]))
    feed.asked("s1")
    #expect(feed.reads["s1"] == .asked)
    feed.snapshot(
      "s1", turns: [Self.turn("t1", 10), Self.turn("t3", 30), Self.turn("t2", 20)], moreBefore: true, withheld: false)
    #expect(feed.turns["s1"]?.map(\.key) == ["t1", "t3", "t2"], "the service's own order stands, never re-sorted by time")
    #expect(feed.reads["s1"] == .live && feed.moreBefore["s1"] == true && feed.holds(["s1"]))
    // a second first page (a resync's) replaces what was held
    feed.snapshot("s1", turns: [Self.turn("t9", 90)], moreBefore: false, withheld: false)
    #expect(feed.turns["s1"]?.map(\.key) == ["t9"])
    // withheld behind the service's first read, with nothing yet: being read
    feed.snapshot("s2", turns: [], moreBefore: false, withheld: true)
    #expect(feed.reads["s2"] == .withheld && !feed.holds(["s2"]))
  }

  @Test("a changed turn replaces its key where it stands; a new one is the session's newest; an older page goes first")
  func changedAndOlder() {
    var feed = ChatThreadFeed()
    feed.snapshot("s1", turns: [Self.turn("t1", 10), Self.turn("t2", 20)], moreBefore: true, withheld: false)
    feed.changed("s1", Self.turn("t1", 10, state: "failed"))
    feed.changed("s1", Self.turn("t3", 30, state: "open"))
    #expect(feed.turns["s1"]?.map(\.key) == ["t1", "t2", "t3"])
    #expect(feed.turns["s1"]?.first?.state == "failed")
    feed.older("s1", turns: [Self.turn("t0", 5), Self.turn("t1", 10)], moreBefore: false)
    #expect(feed.turns["s1"]?.map(\.key) == ["t0", "t1", "t2", "t3"], "a turn held already is not taken twice")
    #expect(feed.turns["s1"]?[1].state == "failed", "what is held stands")
    #expect(feed.moreBefore["s1"] == false)
  }

  @Test("catching up, a refusal, too old and a close keep what is held; a frame after catching up is live again")
  func keepsWhatIsHeld() {
    var feed = ChatThreadFeed()
    feed.snapshot("s1", turns: [Self.turn("t1", 10)], moreBefore: false, withheld: false)
    feed.catchingUp("s1")
    #expect(feed.reads["s1"] == .catchingUp && feed.turns["s1"]?.count == 1)
    feed.changed("s1", Self.turn("t2", 20))
    #expect(feed.reads["s1"] == .live)
    feed.refused("s1", "the desktop did not answer")
    #expect(feed.reads["s1"] == .refused("the desktop did not answer") && feed.turns["s1"]?.count == 2)
    feed.unsupported("s1")
    #expect(feed.reads["s1"] == .unsupported && feed.turns["s1"]?.count == 2)
    feed.unavailable("s1")
    #expect(feed.reads["s1"] == .unavailable && feed.turns["s1"]?.count == 2)
    // the socket live again, no snapshot: only a read that was catching up is live again
    feed.live("s1")
    #expect(feed.reads["s1"] == .unavailable)
    feed.catchingUp("s1")
    feed.live("s1")
    #expect(feed.reads["s1"] == .live && feed.turns["s1"]?.count == 2)
    feed.closed("s1")
    #expect(feed.reads["s1"] == .kept && feed.turns["s1"]?.count == 2)
    feed.closed("s-never")
    #expect(feed.reads["s-never"] == nil, "a session never asked is not closed into being")
    #expect(feed.turns(of: ["s0", "s1"]).keys.sorted() == ["s1"], "the flow reads the chain's sessions it holds")
  }

  @Test("a session withheld behind its first read stays withheld through a drop: the socket live again keeps it so")
  func withheldThroughADrop() {
    var feed = ChatThreadFeed()
    feed.asked("s1")
    feed.snapshot("s1", turns: [], moreBefore: false, withheld: true)
    feed.catchingUp("s1")
    feed.live("s1")
    #expect(feed.reads["s1"] == .withheld, "History still withholds it: never drawn as an empty session")
    #expect(!feed.answeredEmpty("s1"))
    // turns held and withheld: the same
    var held = ChatThreadFeed()
    held.snapshot("s2", turns: [Self.turn("t1", 10)], moreBefore: false, withheld: true)
    held.catchingUp("s2")
    held.live("s2")
    #expect(held.reads["s2"] == .withheld && held.turns["s2"]?.count == 1)
    // a first page that is not withheld, or a turn changed, ends the withholding: the next live is live
    held.snapshot("s2", turns: [Self.turn("t1", 10)], moreBefore: false, withheld: false)
    held.catchingUp("s2")
    held.live("s2")
    #expect(held.reads["s2"] == .live)
    var changed = ChatThreadFeed()
    changed.snapshot("s3", turns: [], moreBefore: false, withheld: true)
    changed.changed("s3", Self.turn("t1", 10))
    changed.catchingUp("s3")
    changed.live("s3")
    #expect(changed.reads["s3"] == .live)
  }

  @Test("the next read: the newest first; an older one only at the top, the newest older first, three at once at most")
  func next() {
    let chain = ["s1", "s2", "s3", "s4", "s5"]
    var feed = ChatThreadFeed()
    #expect(feed.next(chain: chain, atTop: false) == "s5")
    #expect(feed.next(chain: [], atTop: true) == nil)
    feed.asked("s5")
    #expect(feed.next(chain: chain, atTop: false) == nil, "not at the top: nothing older is asked")
    #expect(feed.next(chain: chain, atTop: true) == "s4")
    feed.asked("s4")
    feed.asked("s3")
    #expect(feed.next(chain: chain, atTop: true) == nil, "three open")
    feed.snapshot("s3", turns: [Self.turn("t", 1)], moreBefore: false, withheld: false)
    feed.closed("s3")
    #expect(feed.next(chain: chain, atTop: true) == "s2", "a read closed frees its place")
    // a refusal is not asked again by the rule (Try again does)
    feed.refused("s2", "no")
    feed.closed("s4")
    #expect(feed.next(chain: chain, atTop: true) == "s1")
  }

  @Test("the newest answered with no turn and nothing held: the next older is asked without the top; held, it waits")
  func emptyNewestAsksTheOlder() {
    var feed = ChatThreadFeed()
    let chain = ["sA", "sB"]
    #expect(feed.next(chain: chain, atTop: false) == "sB")
    feed.asked("sB")
    // asked, not answered: nothing more yet
    #expect(feed.next(chain: chain, atTop: false) == nil)
    feed.snapshot("sB", turns: [], moreBefore: false, withheld: false)
    #expect(feed.answeredEmpty("sB"))
    // the run moved to a session with nothing in it yet: the reader has no top to reach, so the older is asked
    #expect(feed.next(chain: chain, atTop: false) == "sA")
    feed.asked("sA")
    #expect(feed.next(chain: chain, atTop: false) == nil)
    // a newest that holds a turn waits for the top, as before
    var held = ChatThreadFeed()
    held.asked("sB")
    held.snapshot("sB", turns: [Self.turn("t1", 10)], moreBefore: false, withheld: false)
    #expect(!held.answeredEmpty("sB") && held.next(chain: chain, atTop: false) == nil)
    // withheld with nothing is being read, never empty
    var withheld = ChatThreadFeed()
    withheld.asked("sB")
    withheld.snapshot("sB", turns: [], moreBefore: false, withheld: true)
    #expect(!withheld.answeredEmpty("sB") && withheld.next(chain: chain, atTop: false) == nil)
  }
}
