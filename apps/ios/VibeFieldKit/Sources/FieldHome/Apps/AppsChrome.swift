import CoreGraphics
import FieldAgents

// MA-6b — the ink and the measures of the phone's Apps (DESIGN.md §2.9's one exception and §8 "The phone's Apps"; the
// record's measures stand where the page's differ). The colours are tokens' (`ChromePalette`); these are the numbers.

/// An app's icon: the crop of its preview, or the fallback squircle (MA-D10 (b)).
enum AppIcon {
  /// What the fallback squircle stands on.
  enum Ground: Equatable {
    case ink(SwarmColor)
    case darkTile
    case fill
  }

  /// What its initial is drawn in.
  enum Letter: Equatable {
    case white
    case ink(SwarmColor)
    case primary
  }

  struct Paint: Equatable {
    let ground: Ground
    let letter: Letter
  }

  /// §2.9: by day the project's ink behind a white letter, by night the dark tile with the letter in the ink, and an
  /// app with no project the theme's fill with its letter in the primary ink.
  static func paint(ink: Int?, dark: Bool) -> Paint {
    guard let ink else { return Paint(ground: .fill, letter: .primary) }
    if dark { return Paint(ground: .darkTile, letter: .ink(.projectInk(ink, .dark))) }
    return Paint(ground: .ink(.projectInk(ink, .light)), letter: .white)
  }

  /// iOS's continuous corner: 22.5% of the side.
  static func corner(side: CGFloat) -> CGFloat { side * 0.225 }

  /// The initial: 26 on a 60 squircle, that proportion at every size.
  static func initialSize(side: CGFloat) -> CGFloat { side * 26 / 60 }

  /// The square the squircle aspect-fills from: the image's full short side, centred.
  static func crop(width: CGFloat, height: CGFloat) -> CGRect {
    let short = min(width, height)
    return CGRect(x: (width - short) / 2, y: (height - short) / 2, width: short, height: short)
  }

  /// The preview's edge on a white shelf.
  static let hairline: CGFloat = 0.5
  /// A live app's or an unopened app's dot: its side, how far outside the squircle, its ring in the paper.
  static let dot: CGFloat = 12
  static let dotOutside: CGFloat = 3
  static let dotRing: CGFloat = 2
  /// The warm app's ring: its width, and how far out from the squircle.
  static let warmRing: CGFloat = 2
  static let warmGap: CGFloat = 2.5
  /// An asleep desktop's apps.
  static let awayOpacity: Double = 0.45
  /// An app that cannot open: its icon over its state's words.
  static let honestSide: CGFloat = 92
}

/// The shelf, at the bar's measure.
enum AppsShelfChrome {
  static let side: CGFloat = AppBar.margin
  /// Under the safe area, which the shelf's scroll view already insets (item 273).
  static let topInset: CGFloat = 14
  static let searchHeight: CGFloat = 48
  static let across = 4
  static let icon: CGFloat = 60
  static let nameSize: CGFloat = 11
  static let nameLine: CGFloat = 13
  static let nameLines = 2
  static let rowGap: CGFloat = 14
  static let headSize: CGFloat = 20
  static let headCount: CGFloat = 13

  /// The tab, receded to a card at the foot.
  static let cardScale: CGFloat = 0.92
  static let cardShowing: CGFloat = 106
  static let cardRadius: CGFloat = 44
  static let grabberWidth: CGFloat = 40
  static let grabberHeight: CGFloat = 5
  static let grabberOpacity: Double = 0.3
}

/// A3 (2026-12-03) — the shelf's islands, at the phone's measure on the ruled page (Apps and Pages v0.6–v0.11, its
/// `.isl`, `.isl-h`, `.rowx`, `.pc`, `.seal`, `.pubs` and `.pinmk`): every part of the shelf on its own island, white
/// on the grouped grey by day and `#1C1C1E` on black by night (iOS's grouped colours, the system's own). *(Until A3 the
/// shelf's projects were folders, two across: MA-D9 A, item 419. AP-D5 (a) put each on an island.)*
enum AppsIsland {
  /// From the screen's sides, and between two islands; the search field stands 14 over the first.
  static let side: CGFloat = 14
  static let gap: CGFloat = 12
  static let underSearch: CGFloat = 14
  /// Inside an island: 14 at its top, 16 at its sides and its foot; corners 28.
  static let insetTop: CGFloat = 14
  static let insetSide: CGFloat = 16
  static let insetBottom: CGFloat = 16
  static let radius: CGFloat = 28
  /// Its edge: a hairline of black at 4% by day and white at 8% by night; by day a shadow of two, none by night.
  static let edge: CGFloat = 0.5
  static let edgeDay: Double = 0.04
  static let edgeNight: Double = 0.08

  /// The head: 28 tall and 12 over what it holds; its glyph 20, its name 17/650, its count 13 at its right end.
  static let headHeight: CGFloat = 28
  static let headGap: CGFloat = 12
  static let headParts: CGFloat = 8
  static let headGlyph: CGFloat = 20
  static let headName: CGFloat = 17
  static let headCount: CGFloat = 13
  /// The expand: a 28 round on the fill at the head's right end, its chevron 14, turned down while folded.
  static let expand: CGFloat = 28
  static let expandChevron: CGFloat = 14

  /// A row of pages: 14 under the apps, the cards 12 apart, bleeding to the island's edges and padded back.
  static let rowTop: CGFloat = 14
  static let rowGap: CGFloat = 12
  /// Where the row fades as the island's edge cuts it: over its last 60 at the right while more is to swipe (from 64
  /// in to 4 in), and over 44 at the left once it has been swiped (from 4 in to 48 in).
  static let fadeRight: CGFloat = 64
  static let fadeLeft: CGFloat = 48
  static let fadeEdge: CGFloat = 4
}

/// A3 (2026-12-03; AP-D4 (a), AP-D6 (a), AP-D9 (a)) — a page's card: its preview at 16:10 with the maker's seal at
/// its bottom left, then its title and a line under it.
enum AppsCardChrome {
  /// In Favorites and Recent the cards are small; on a project's island they are wide.
  static let small: CGFloat = 150
  static let wide: CGFloat = 248
  /// Under 200 a card takes the small type and corners.
  static let smallUnder: CGFloat = 200
  static let aspect: CGFloat = 16.0 / 10.0
  static func radius(width: CGFloat) -> CGFloat { width < smallUnder ? 11 : 14 }
  static func titleSize(width: CGFloat) -> CGFloat { width < smallUnder ? 13 : 15 }
  static func titleTop(width: CGFloat) -> CGFloat { width < smallUnder ? 6 : 8 }
  static func metaSize(width: CGFloat) -> CGFloat { width < smallUnder ? 11 : 12 }
  static let titleLines = 2

  /// The seal: the maker's mark on die-cut sticker paper, 28 (24 on a small card), 8 in (6), its corners 30% of its
  /// side, tilted 5° back, its mark at 64%.
  static func seal(width: CGFloat) -> CGFloat { width < smallUnder ? 24 : 28 }
  static func sealInset(width: CGFloat) -> CGFloat { width < smallUnder ? 6 : 8 }
  static let sealCorner: CGFloat = 0.3
  static let sealTilt: Double = -5
  static let sealMark: CGFloat = 0.64

  /// AP-D9 (a): the globe sticker at the preview's bottom right, 26 (22), 7 in (5), tilted 8° back.
  static func globe(width: CGFloat) -> CGFloat { width < smallUnder ? 22 : 26 }
  static func globeInset(width: CGFloat) -> CGFloat { width < smallUnder ? 5 : 7 }
  /// On an icon it is 36% of the side, never under 15, standing 8% of the side out past its corner.
  static func globe(icon side: CGFloat) -> CGFloat { max(15, side * 0.36) }
  static func globeOut(icon side: CGFloat) -> CGFloat { side * 0.08 }
  static let globeTilt: Double = -8
  static let globeMark: CGFloat = 0.68

  /// A favorite page's star on its disc, top right of the preview: a 24 round of black at 55% holding a white star 14,
  /// 7 in.
  static let starDisc: CGFloat = 24
  static let starInset: CGFloat = 7
  static let star: CGFloat = 14
  static let starDiscOpacity: Double = 0.55

  /// AP-7d (2026-12-04; DESIGN.md §8 "The phone's Apps", a URL page, as the Mac's card draws it): in the preview's
  /// place, §13's `link` at 22 (18 on a small card), 6 (4) over the site's host at 13/500 (11/500), both centred, held
  /// 16 (12) in from the sides.
  static func linkGlyph(width: CGFloat) -> CGFloat { width < smallUnder ? 18 : 22 }
  static func hostSize(width: CGFloat) -> CGFloat { width < smallUnder ? 11 : 13 }
  static func linkGap(width: CGFloat) -> CGFloat { width < smallUnder ? 4 : 6 }
  static func linkSide(width: CGFloat) -> CGFloat { width < smallUnder ? 12 : 16 }
}

/// The open app's one glass row, Safari's iOS 26 grammar at the bar's measure.
enum AppsGlassRow {
  static let height: CGFloat = AppBar.height
  static let side: CGFloat = AppBar.margin
  static let circle: CGFloat = 62
  static let capsuleGap: CGFloat = 24
  static let capsuleIcon: CGFloat = 30
  static let nameSize: CGFloat = 15
  static let desktopSize: CGFloat = 12
  static let osMark: CGFloat = 11
  static let foldedHeight: CGFloat = 30
  static let foldedName: CGFloat = 13
  /// Reduce Motion's fade in the zoom's place (M6).
  static let reducedFade: Double = 0.14

  /// What the row's two circles and their gaps leave of the screen.
  static func capsuleWidth(screen: CGFloat) -> CGFloat {
    screen - 2 * (side + circle + capsuleGap)
  }
}
