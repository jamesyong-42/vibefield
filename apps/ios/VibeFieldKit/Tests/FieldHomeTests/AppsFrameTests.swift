import FieldProduct
import Foundation
import SwiftUI
import Testing
import UIKit

@testable import FieldHome

/// A4 (2026-12-03; AW-D1 (a), AW-D3 (a), AW-D6 (a), AW-D7 (a), AW-D8 (a)) — the open app's frame on the iPhone, held
/// where a decision is a pure rule: the fold on scroll, the ink on the page's own bands, ⋯'s verbs, the star's words,
/// the card's foot, and which readings prove the apps whose kept stores stay. How the frame looks and moves is for a
/// device: nothing here was seen on a screen.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("A4 — the frame: the fold, the bands' ink, ⋯'s verbs, the star's words, the card's foot")
struct AppsFrameTests {
  // MARK: - The fold

  @Test("a scroll down of more than 3 past 40 folds the row; a scroll up of more than 6 brings it back")
  func foldOnScroll() {
    var fold = AppsRowFold()
    fold.scrolled(to: 30)
    #expect(fold.folded == false, "under 40 it stands")
    fold.scrolled(to: 80)
    #expect(fold.folded)
    fold.scrolled(to: 82)
    #expect(fold.folded, "a scroll of 2 changes nothing")
    fold.scrolled(to: 78)
    #expect(fold.folded, "back 4 is not back 6")
    fold.scrolled(to: 70)
    #expect(fold.folded == false)
  }

  @Test("back at the top the row stands, and a tap on the pill brings it back")
  func foldAtTheTop() {
    var fold = AppsRowFold()
    fold.scrolled(to: 200)
    #expect(fold.folded)
    fold.scrolled(to: 5)
    #expect(fold.folded == false)
    fold.scrolled(to: 300)
    #expect(fold.folded)
    fold.unfold()
    #expect(fold.folded == false)
  }

  @Test("the fold's numbers: a 30 pill with its name at 13, and the page then ends 59 above the foot")
  func foldNumbers() {
    #expect(AppsFrameChrome.pillHeight == 30 && AppsFrameChrome.pillName == 13)
    #expect(AppsFrameChrome.foldedFoot == 59)
    #expect(AppsFrameChrome.star == 36 && AppsFrameChrome.starGlyph == 20 && AppsFrameChrome.starTrail == 7)
    #expect(AppsFrameChrome.qr == 196)
  }

  // MARK: - The bands (AW-D3 (a))

  @Test("on a dark band the ink is light, on a light band dark")
  func bandInk() {
    let navy = UIColor(red: 0x1D / 255, green: 0x2B / 255, blue: 0x5E / 255, alpha: 1)
    let paper = UIColor(red: 0xF5 / 255, green: 0xF2 / 255, blue: 0xEC / 255, alpha: 1)
    #expect(AppsBandInk.scheme(on: navy) == .dark)
    #expect(AppsBandInk.scheme(on: paper) == .light)
    #expect(AppsBandInk.scheme(on: .black) == .dark)
    #expect(AppsBandInk.scheme(on: .white) == .light)
  }

  @Test("the top band is the page's theme colour, else its background; the foot's its background, else the theme's")
  func bandColours() {
    let theme = UIColor.red
    let ground = UIColor.blue
    let both = AppsPageColors(top: theme, bottom: ground)
    #expect(both.topBand == theme && both.bottomBand == ground)
    let noTheme = AppsPageColors(top: nil, bottom: ground)
    #expect(noTheme.topBand == ground && noTheme.bottomBand == ground)
    let none = AppsPageColors()
    #expect(none.topBand == nil && none.bottomBand == nil)
  }

  // MARK: - ⋯

  @Test("⋯ holds Reload while a page stands, then Versions and Open on ‹desktop› once they answer, Open in ‹host›, About")
  func verbs() {
    let page = AppsFrameVerb.of(page: true, versions: false, openOn: nil, hosted: nil).map(\.word)
    #expect(page == ["Reload", "About this app"])
    let all = AppsFrameVerb.of(page: true, versions: true, openOn: "Mac mini", hosted: "claude.ai").map(\.word)
    #expect(all == ["Reload", "Versions", "Open on Mac mini", "Open in claude.ai", "About this app"])
    let honest = AppsFrameVerb.of(page: false, versions: false, openOn: nil, hosted: "claude.ai").map(\.word)
    #expect(honest == ["Open in claude.ai", "About this app"])
    let notYet = AppsFrameDoors.notYet
    #expect(notYet.versions == false && notYet.openOn == false, "no door answers either yet: nothing inert lands")
  }

  @Test("Keep left ⋯ for the star (AW-D7 (a)): no verb says Keep")
  func noKeepInTheMenu() {
    let words = AppsFrameVerb.of(page: true, versions: true, openOn: "studio", hosted: "claude.ai").map(\.word)
    let keeps = words.contains { $0.localizedCaseInsensitiveContains("keep") }
    #expect(keeps == false)
  }

  // MARK: - The star

  @Test("the star says Add to Favorites while off and Remove from Favorites while on")
  func starWords() {
    #expect(AppsFavoriteWords.star(on: false) == "Add to Favorites")
    #expect(AppsFavoriteWords.star(on: true) == "Remove from Favorites")
  }

  // MARK: - The card's foot

  @Test("the card's foot is the project and the day, or the day alone")
  func cardFoot() throws {
    let utc = try #require(TimeZone(identifier: "UTC"))
    let locale = Locale(identifier: "en_US")
    let withProject = AppsAbout(
      title: "Trip", madeBy: nil, project: "Kyoto trip", desktop: "on studio", at: 1_796_126_400_000, noPreview: nil)
    #expect(withProject.cardFoot(locale: locale, timeZone: utc) == "Kyoto trip · Dec 1, 2026")
    let alone = AppsAbout(
      title: "Trip", madeBy: nil, project: nil, desktop: "on studio", at: 1_796_126_400_000, noPreview: nil)
    #expect(alone.cardFoot(locale: locale, timeZone: utc) == "Dec 1, 2026")
  }
}
