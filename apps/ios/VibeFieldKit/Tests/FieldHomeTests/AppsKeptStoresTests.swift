import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// A4 (2026-12-03; PB-3's "a kept store per app on the phone") — which readings of the shelf prove the apps the phone
/// still holds, so that every other app's kept store goes (`WebAppStores`, FieldWeb's rows): only a complete live one.
/// AP-4 (2026-12-04): each kind by its own door, a store keyed by its thing's target key.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("A4 — the kept stores: which readings prove the apps the phone holds")
struct AppsKeptStoresTests {
  private static func held(_ reading: AppsFeed.Reading, _ shape: AppsShape) -> Set<String>? {
    AppsKeptStores.proofs(reading).first { $0.shape == shape }?.held
  }

  @Test("only a complete live reading of the pages proves which pages the phone holds; any other proves nothing")
  func keptStoresHeld() throws {
    var live = AppsFeed.Reading()
    live.phase = .live
    live.livePhase = .live
    live.apps = [try IndexAppRow(json: AppsWire.row("a")), try IndexAppRow(json: AppsWire.row("b"))]
    #expect(Self.held(live, .page) == ["page:a", "page:b"])
    var clipped = live
    clipped.clipped = true
    #expect(Self.held(clipped, .page) == nil)
    var reading = live
    reading.phase = .reading(device: nil)
    #expect(Self.held(reading, .page) == nil)
    var off = live
    off.phase = .unavailable
    #expect(Self.held(off, .page) == nil)
    var empty = AppsFeed.Reading()
    empty.phase = .live
    empty.livePhase = .live
    #expect(Self.held(empty, .page) == [], "a home that answers no pages holds none")
  }

  @Test("AP-7d: a page's stores are both doors': History's pages and the published, proven only when both have answered")
  func pagesOfBothDoors() throws {
    var reading = AppsFeed.Reading()
    reading.phase = .live
    reading.apps = [try IndexAppRow(json: AppsWire.row("a"))]
    reading.live = [
      try ArtifactViewRow(json: AppsLive.row("x")),
      try ArtifactViewRow(json: AppsLive.row("pub", published: AppsLive.pagePublished("pub"))),
    ]
    #expect(Self.held(reading, .page) == nil, "the apps' door not answered yet may hold a published page's store")
    reading.livePhase = .live
    let pageKey = "page:\(AppsLive.pageId("pub"))"
    #expect(Self.held(reading, .page) == ["page:a", pageKey])
    #expect(Self.held(reading, .app) == ["app:x"], "a published page is no app's store")
    reading.livePhase = .refused
    #expect(Self.held(reading, .page) == ["page:a"], "a home that does not offer the door has no published page here")
    reading.livePhase = .unavailable
    #expect(Self.held(reading, .page) == nil)
  }

  @Test("AP-4: the apps' door proves the apps on its own; a reading of one kind never speaks for the other's stores")
  func eachKindItsOwnProof() throws {
    var reading = AppsFeed.Reading()
    reading.live = [try ArtifactViewRow(json: AppsLive.row("x"))]
    #expect(Self.held(reading, .app) == nil, "the apps' list not read yet proves nothing")
    reading.livePhase = .live
    #expect(Self.held(reading, .app) == ["app:x"])
    #expect(Self.held(reading, .page) == nil, "the pages still waiting prove nothing of the pages")
    reading.livePhase = .refused
    #expect(Self.held(reading, .app) == nil)
    let apps = AppsKeptStores.Proof(shape: .app, held: [])
    let pages = AppsKeptStores.Proof(shape: .page, held: [])
    #expect(apps.speaksFor("app:x") && !apps.speaksFor("page:a") && !apps.speaksFor("bare"))
    #expect(pages.speaksFor("page:a") && pages.speaksFor("bare") && !pages.speaksFor("app:x"))
  }
}
