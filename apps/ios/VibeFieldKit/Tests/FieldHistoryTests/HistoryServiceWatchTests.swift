import FieldProduct
import Foundation
import Testing

@testable import FieldHistory

// HR-V7 (2026-11-30; DESIGN.md §8 "The thread's states", Not available) — a desktop's reader hands Chat's thread the
// push of History's status on that desktop (`index.status.subscribe`) over its own door: each frame's daemon phase,
// as whole values; nothing when it has no door, is closed, or the door refuses the push.

/// A door that answers the status push with the contracts' goldens, and can refuse it.
@MainActor
private final class StatusDoor: HistoryDoor {
  var tails: [(method: String, shape: SubscriptionShape)] = []
  var refuse: FieldProductError?
  var snapshot: JSONValue?
  var deliver: (@MainActor (JSONValue) -> Void)?
  var cancelled = 0

  func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
    if method == "index.status" { return try Fixture.json("index-status.valid") }
    throw FieldProductError(kind: "NOT_FOUND", message: method)
  }

  func tail(
    _ method: String, params: JSONValue?, shape: SubscriptionShape,
    onSnapshot: @escaping @MainActor (JSONValue) -> Void,
    onDelta: @escaping @MainActor (JSONValue) -> Void
  ) async throws -> HistoryTailHandle {
    tails.append((method, shape))
    if let refuse { throw refuse }
    if let snapshot { onSnapshot(snapshot) }
    deliver = onDelta
    return HistoryTailHandle { [weak self] in self?.cancelled += 1 }
  }

  func close() {}
}

/// What a watch heard, in order.
@MainActor
private final class Heard {
  var phases: [String?] = []
}

@Suite("HR-V7 — History's service on a desktop, pushed to Chat's thread")
@MainActor
struct HistoryServiceWatchTests {
  @Test("the push is the status feed, whole values; each frame says its daemon's phase, an unreadable one says nothing")
  func phases() async throws {
    let door = StatusDoor()
    door.snapshot = try Fixture.json("index-status.failed")
    let reader = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door)
    let heard = Heard()
    let handle = await reader.watchService { heard.phases.append($0) }
    #expect(handle != nil)
    let asked = door.tails.map(\.method)
    let shape = door.tails.first?.shape.kind
    #expect(asked == ["index.status.subscribe"] && shape == .stream)
    #expect(heard.phases == ["failed"])
    let rebuilding = try Fixture.json("index-status.rebuilding")
    let ready = try Fixture.json("index-status.valid")
    door.deliver?(rebuilding)
    door.deliver?(.string("not a status"))
    door.deliver?(ready)
    #expect(heard.phases == ["failed", "rebuilding", "ready"])
    handle?.cancel()
    #expect(door.cancelled == 1)
  }

  @Test("no door, a closed reader, or a door that refuses the push: nothing is heard")
  func nothingHeard() async throws {
    let none = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: nil)
    let noDoor = await none.watchService { _ in Issue.record("heard with no door") }
    #expect(noDoor == nil)
    let door = StatusDoor()
    let closed = HistoryDesktopReader(deviceId: "dev-1", name: "studio", door: door)
    closed.close()
    let afterClose = await closed.watchService { _ in Issue.record("heard when closed") }
    #expect(afterClose == nil && door.tails.isEmpty)
    let older = StatusDoor()
    older.refuse = FieldProductError(kind: "NOT_FOUND", message: "index.status.subscribe")
    let refused = HistoryDesktopReader(deviceId: "dev-2", name: "loft", door: older)
    let refusal = await refused.watchService { _ in Issue.record("heard when refused") }
    #expect(refusal == nil)
  }
}
