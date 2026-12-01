import Foundation
import Testing

@testable import FieldProduct

/// IOS-12c (M-c1; PC-L1, one Chat) — what Chat reads of a spark on the phone. The phone's derivation of the facts from
/// its own entry (`ChatFlowSpark(entry:)`), which no golden of the Mac's can hold, and the hello's words. HR-V7 (vfp-7,
/// 2026-11-28; S20.5): these rows stood in ChatFlowGoldenTests beside the record fold's goldens, and stay when the fold
/// and its goldens retire, since the thread reads the same facts (`ChatThreadRules`, held to the chat-thread goldens).
@Suite("IOS-12c — what Chat reads of a spark on the phone, and the hello's words")
struct ChatFlowFactsTests {
  @Test("the hello's words and starters are NS-D4's, and only the canon's")
  func hello() {
    #expect(
      ChatFlowWords.hello("Vela")
        == "Hi, I'm Vela. I can start agents for you, keep track of the ones you run, and carry work between them. "
        + "What first?")
    #expect(ChatFlowWords.starters.map(\.glyph) == [.agents, .session, .duplicate])
  }

  // MARK: - The phone's own facts

  @Test("the phone reads a spark's facts from its own entry: with no run on the board, its record decides")
  func factsWithNoRun() throws {
    let list = try ComposeSparksList(json: try Fixture.json("compose-sparks-list.turned"))
    let entries = SparkEntries.entries(sparks: list.sparks, rows: [], items: [])
    let facts = Dictionary(uniqueKeysWithValues: entries.map { ($0.spark.name, ChatFlowSpark(entry: $0)) })
    // Vela turned (a time), Lyra never has but is awake, Juno is asleep and says nothing: none is new
    #expect(facts["Vela"]?.turnedAt == "2026-11-01T08:40:12.000Z" && facts["Vela"]?.isNew == false)
    #expect(facts["Lyra"]?.turnedAt == nil && facts["Lyra"]?.isNew == false)
    #expect(facts["Juno"]?.isNew == false && facts["Juno"]?.awake == false)
    #expect(facts.values.allSatisfy { !$0.working && !$0.blocked && !$0.waiting })

    // Lyra asleep, never having worked: new, as the Mac's `sparkIsNew` says
    let sparks = try #require(try Fixture.json("compose-sparks-list.turned")["sparks"]?.arrayValue)
    let lyra = try #require(sparks.first { $0["name"] == .string("Lyra") })
    let session = Self.with(lyra["session"], ["live": .bool(false)])
    let asleep = try SparkSummary(json: Self.with(lyra, ["session": session]))
    let entry = try #require(SparkEntries.entries(sparks: [asleep], rows: [], items: []).first)
    #expect(ChatFlowSpark(entry: entry).isNew)

    // no session at all: new
    let none = try SparkSummary(json: Self.without(lyra, "session"))
    let bare = try #require(SparkEntries.entries(sparks: [none], rows: [], items: []).first)
    #expect(ChatFlowSpark(entry: bare).isNew)
  }

  @Test("with its own run on the board: pending is never new, the record alone decides, and the row says busy")
  func factsWithItsRun() throws {
    let rowJSON = try Fixture.json("agent-remote-row.spark")
    let sparks = try #require(try Fixture.json("compose-sparks-list.turned")["sparks"]?.arrayValue)
    let lyra = try #require(sparks.first { $0["name"] == .string("Lyra") })
    // Lyra as the row's spark: its id, its desktop and its session's run
    let record = Self.with(
      lyra,
      [
        "id": try #require(rowJSON["spark"]), "device": try #require(rowJSON["device"]),
        "session": Self.with(lyra["session"], ["runtimeRunId": try #require(rowJSON["runtimeRunId"])]),
      ])
    func facts(_ spark: JSONValue, _ monitor: [String: JSONValue], dropping: String? = nil) throws -> ChatFlowSpark {
      var changed = Self.with(rowJSON["monitorRow"], monitor)
      if let dropping { changed = Self.without(changed, dropping) }
      let row = try AgentRemoteRow(json: Self.with(rowJSON, ["monitorRow": changed]))
      let entry = try #require(
        SparkEntries.entries(sparks: [try SparkSummary(json: spark)], rows: [row], items: []).first)
      #expect(entry.run != nil)
      return ChatFlowSpark(entry: entry)
    }
    // never turned, by its record: new; the row waits on you (`blocked`), so it is blocked, not working
    let never = try facts(record, [:])
    #expect(never.isNew && never.blocked && !never.working && never.awake)
    // turned, by its record: not new
    #expect(try !facts(Self.with(record, ["turnedAt": .string("2026-11-05T10:00:00.000Z")]), [:]).isNew)
    // pending (AR-4): never new
    #expect(try !facts(record, ["pending": .bool(true)]).isNew)
    // at work: working, and not blocked
    let busy = try facts(record, ["status": .string("working")], dropping: "wait")
    #expect(busy.working && !busy.blocked)
  }

  // MARK: - A spark's record, changed

  static func with(_ value: JSONValue?, _ changes: [String: JSONValue]) -> JSONValue {
    var fields = value?.objectValue ?? [:]
    for (key, change) in changes { fields[key] = change }
    return .object(fields)
  }

  static func without(_ value: JSONValue, _ key: String) -> JSONValue {
    var fields = value.objectValue ?? [:]
    fields[key] = nil
    return .object(fields)
  }
}
