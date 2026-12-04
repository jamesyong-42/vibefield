import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// A4 (2026-12-03; PB-3's "a kept store per app on the phone") — which readings of the shelf prove the apps the phone
/// still holds, so that every other app's kept store goes (`WebAppStores`, FieldWeb's rows): only a complete live one.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("A4 — the kept stores: which readings prove the apps the phone holds")
struct AppsKeptStoresTests {
  @Test("only a complete live reading proves which apps the phone holds; any other proves nothing")
  func keptStoresHeld() throws {
    var live = AppsFeed.Reading()
    live.phase = .live
    live.apps = [try IndexAppRow(json: AppsWire.row("a")), try IndexAppRow(json: AppsWire.row("b"))]
    #expect(AppsKeptStores.held(live) == ["a", "b"])
    var clipped = live
    clipped.clipped = true
    #expect(AppsKeptStores.held(clipped) == nil)
    var reading = live
    reading.phase = .reading(device: nil)
    #expect(AppsKeptStores.held(reading) == nil)
    var off = live
    off.phase = .unavailable
    #expect(AppsKeptStores.held(off) == nil)
    var empty = AppsFeed.Reading()
    empty.phase = .live
    #expect(AppsKeptStores.held(empty) == [], "a home that answers no apps holds none")
  }
}
