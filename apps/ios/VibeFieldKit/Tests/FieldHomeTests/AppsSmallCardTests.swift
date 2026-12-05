import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// AP-8 (2026-12-05; AT-D5 (a)) — a page is a card everywhere on the phone, an app an icon: one small card's measures,
/// each place's width beside its icon, and the one switch every place draws through (DESIGN.md §8 "The phone's Apps",
/// AP-8's amendment). How any of it looks is for a device: nothing here was seen on a screen.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@MainActor
@Suite("AP-8 — a page's small card off the shelf: the strip, the pour, the drop, the frame, the search group")
struct AppsSmallCardTests {
  @Test("each place's icon and card: the strip 60 and 76, the pour 36 and 46, the drop 40 and 58, the frame's three")
  func places() {
    let measures = AppsPicturePlace.allCases.map { "\($0.icon)/\($0.card)" }
    #expect(measures == ["60.0/76.0", "36.0/46.0", "40.0/58.0", "30.0/32.0", "44.0/64.0", "92.0/148.0", "32.0/40.0"])
    #expect(AppsPicturePlace.pour.card < AppsPull.pourGap, "the pour's cards stand clear of each other, 50 apart")
  }

  @Test("the small card is 16:10, its corners 13% of its width from 5 to 11, a URL page's link 45% of its height")
  func measures() {
    #expect(AppsSmallCardChrome.height(width: 76) == 47.5)
    let corners = [76, 46, 58, 32, 64, 148, 40].map { AppsSmallCardChrome.corner(width: CGFloat($0)) }
    #expect(corners == [10, 6, 8, 5, 8, 11, 5])
    let glyphs = [76, 32, 148].map { AppsSmallCardChrome.glyph(width: CGFloat($0)) }
    #expect(glyphs == [21, 10, 22])
  }

  @Test("the one switch: an app is its icon at the place's side, a page of either kind its card at the place's width")
  func pictureSwitch() throws {
    let app = AppsThing.of(try ArtifactViewRow(json: AppsLive.row("a1")))
    let found = AppsThing.page(try IndexAppRow(json: AppsWire.row("p1")))
    let published = AppsThing.of(
      try ArtifactViewRow(json: AppsLive.row("pub", published: AppsLive.pagePublished("pub"))))
    let link = AppsThing.of(try ArtifactViewRow(json: AppsLive.link("l1")))
    #expect(AppsThingPicture.height(app, at: .strip) == 60)
    #expect(AppsThingPicture.corner(app, at: .strip) == AppIcon.corner(side: 60))
    for page in [found, published, link] {
      #expect(AppsThingPicture.height(page, at: .strip) == 47.5)
      #expect(AppsThingPicture.corner(page, at: .strip) == 10)
      #expect(AppsThingPicture.height(page, at: .bar) == 20)
      #expect(AppsThingPicture.corner(page, at: .bar) == 5)
    }
  }
}
