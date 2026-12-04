import CoreGraphics
import Foundation

// Item 419 — how the phone's shelf moves, as values (DESIGN.md §8 "The phone's Apps": "Under a finger", "The open
// app"): the system's app launch at the shelf's measure. Every number that decides a motion stands here, once, and the
// views read it; how each feels under a finger is to be tried on a device. *(A3, 2026-12-03: the folder's motion went
// with the folders, AP-D5 (a): each project stands on an island of its own.)*

/// An icon under a finger.
enum AppsPress {
  /// How dark a pressed icon stands: black at this share over its squircle alone, as a Home Screen icon darkens.
  static let dim: Double = 0.4
  /// How long the dark takes to lift once the finger has gone. It arrives at once.
  static let lifts: Double = 0.25

  /// The dark over an icon.
  static func dim(pressed: Bool) -> Double { pressed ? dim : 0 }
}

extension AppIcon {
  /// What a long press lifts out of a tile `rect`: the icon alone, the squircle at the tile's top centre, never its
  /// name.
  static func lift(in rect: CGRect, side: CGFloat) -> CGRect {
    CGRect(x: rect.midX - side / 2, y: rect.minY, width: side, height: side)
  }
}

extension AppsShelfChrome {
  /// A tile's name stands this far under its icon.
  static let nameGap: CGFloat = 5
}

/// Where an app's icon stands on the shelf. One app stands in more than one place (in Recent and in its own group,
/// as App Library's do), and its screen zooms out of the one that was tapped.
enum AppsPlace: Hashable {
  case recent, kept, noProject, matched
  /// On the island of the project with this key.
  case project(String)

  /// The place's name, in a key no screen zooms from.
  var tag: String {
    switch self {
    case .recent: "recent"
    case .kept: "kept"
    case .noProject: "no-project"
    case .matched: "matched"
    case .project(let key): "project:\(key)"
    }
  }
}

/// The icon the last open was asked from.
struct AppsZoomAsk: Equatable {
  let place: AppsPlace
  let appKey: String
}

/// Which icon an app's screen zooms out of, and back into.
enum AppsZoomSource {
  /// The key an app's icon carries at `place`. The screen zooms from the app's own key, so only the icon asked
  /// carries it, and every other standing of the same app carries a key no screen names. Two icons under one key
  /// leave the choice to the system, and a screen may leave one and come back into another.
  static func id(appKey: String, at place: AppsPlace, asked: AppsZoomAsk?) -> String {
    asked == AppsZoomAsk(place: place, appKey: appKey) ? appKey : "\(appKey)|\(place.tag)"
  }
}
