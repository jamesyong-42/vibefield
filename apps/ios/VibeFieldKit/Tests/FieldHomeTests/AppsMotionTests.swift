import CoreGraphics
import Testing

@testable import FieldHome

/// Item 419 (DESIGN.md §8 "The phone's Apps": "Under a finger", "The open app") — the shelf moves as the Home Screen
/// does, held where a decision is a pure rule: the dark under a finger, what a long press lifts, and which icon a
/// screen zooms out of. How any of it feels under a finger is to be tried on a device. *(A3, 2026-12-03: the folder's
/// rows went with the folders, AP-D5 (a).)*
///
/// No key path, no `try` and no `mutating` call inside an #expect/#require argument: hoisted into a `let` first. No
/// side of a comparison is arithmetic on bare literals (read as Int, which a CGFloat never equals).
@Suite("item 419 — the shelf moves as the Home Screen does: the press, the lift, the zoom's source")
struct AppsMotionTests {
  // MARK: - The numbers

  @Test("the press's numbers, as DESIGN.md §8 says them")
  func numbers() {
    #expect(AppsPress.dim == 0.4 && AppsPress.lifts == 0.25)
    #expect(AppsShelfChrome.nameGap == 5)
  }

  // MARK: - Under a finger

  @Test("under a finger an icon stands under black at 40%, and under none once the finger has gone")
  func press() {
    #expect(AppsPress.dim(pressed: true) == 0.4)
    #expect(AppsPress.dim(pressed: false) == 0)
  }

  @Test("a long press lifts the icon alone: its squircle at the tile's top centre, never its name")
  func lift() {
    let cell = CGRect(x: 10, y: 20, width: 90, height: 91)
    let lifted = AppIcon.lift(in: cell, side: 60)
    #expect(lifted == CGRect(x: 25, y: 20, width: 60, height: 60))
  }

  // MARK: - The zoom's source

  @Test("only the icon asked carries the app's key: its other standings, and another app there, carry none")
  func source() {
    let key = "mini:app-1"
    let asked = AppsZoomAsk(place: .recent, appKey: key)
    let tapped = AppsZoomSource.id(appKey: key, at: .recent, asked: asked)
    #expect(tapped == key)
    let elsewhere = AppsZoomSource.id(appKey: key, at: .noProject, asked: asked)
    #expect(elsewhere != key, "the same app in its own group")
    let onIsland = AppsZoomSource.id(appKey: key, at: .project("project-1"), asked: asked)
    #expect(onIsland != key, "the same app on its project's island")
    let other = AppsZoomSource.id(appKey: "mini:app-2", at: .recent, asked: asked)
    #expect(other != "mini:app-2", "another app in the place asked was not the one asked")
    let unasked = AppsZoomSource.id(appKey: key, at: .recent, asked: nil)
    #expect(unasked != key, "before any tap on the shelf no icon of it carries the key")
  }

  @Test("no two standings of an app share a key")
  func sourcesDiffer() {
    let key = "mini:app-1"
    let places: [AppsPlace] = [.recent, .kept, .noProject, .matched, .project("a"), .project("b")]
    let ids = places.map { AppsZoomSource.id(appKey: key, at: $0, asked: nil) }
    let distinct = Set(ids)
    #expect(distinct.count == places.count)
    #expect(distinct.contains(key) == false)
  }
}
