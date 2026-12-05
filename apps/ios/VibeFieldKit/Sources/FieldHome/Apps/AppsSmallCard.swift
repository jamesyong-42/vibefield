import FieldDesign
import FieldProduct
import SwiftUI

// AP-8 (2026-12-05; AT-D5 (a), the person's pick that day on the page The Page Questions) — a page is a card everywhere
// on the phone, an app an icon (DESIGN.md §8 "The phone's Apps", AP-8's amendment). Off the shelf a page is a SMALL
// card: its preview at 16:10 from its top, its corners a share of its width, the separator's hairline, and no seal,
// star or globe at these sizes. Search's strip, the pull's pour, the drop, the frame and Everything's Apps group each
// name their place here, and this one view draws a page's card in every one of them; `AppsThing.of` says which a thing
// is. Nothing of it has been seen on a device.

/// Where a thing's picture stands off the shelf: an app's icon side there, and a page's card width there. The widths
/// are the kit's, set from the page's drawing (‹to pick›, DESIGN.md §8).
enum AppsPicturePlace: CaseIterable, Sendable {
  /// Search's strip: four across, an icon at 60.
  case strip
  /// The pull's pour: the strip's four out of the island, an icon at 36, 50 apart.
  case pour
  /// The drop out of the island: an icon at 40.
  case drop
  /// The frame's capsule, before the name: an icon at 30.
  case bar
  /// The app's card (its sheet), at its head: an icon at 44.
  case sheet
  /// The honest screen: an icon at 92.
  case honest
  /// Everything's Apps group: a row's icon at 32.
  case search

  /// An app's icon side here.
  var icon: CGFloat {
    switch self {
    case .strip: AppsShelfChrome.icon
    case .pour: AppsPull.pourIcon
    case .drop: AppsDrop.icon
    case .bar: AppsGlassRow.capsuleIcon
    case .sheet: AppsFrameChrome.cardIcon
    case .honest: AppIcon.honestSide
    case .search: SearchSheet.offerDisc
    }
  }

  /// A page's card width here.
  var card: CGFloat {
    switch self {
    case .strip: 76
    case .pour: 46
    case .drop: 58
    case .bar: 32
    case .sheet: 64
    case .honest: 148
    case .search: 40
    }
  }
}

/// The small card's measures: the shelf card's 16:10, its corners 13% of its width (never under 5, never over 11, the
/// shelf's small card's), and a URL page's `link` at 45% of its height (never under 10, never over 22, the shelf card's
/// glyph).
enum AppsSmallCardChrome {
  static let aspect = AppsCardChrome.aspect
  static let cornerShare: CGFloat = 0.13
  static let cornerFloor: CGFloat = 5
  static let cornerCeiling: CGFloat = 11
  static let glyphShare: CGFloat = 0.45
  static let glyphFloor: CGFloat = 10
  static let glyphCeiling: CGFloat = 22

  static func height(width: CGFloat) -> CGFloat { width / aspect }

  static func corner(width: CGFloat) -> CGFloat {
    min(cornerCeiling, max(cornerFloor, (width * cornerShare).rounded()))
  }

  static func glyph(width: CGFloat) -> CGFloat {
    min(glyphCeiling, max(glyphFloor, (height(width: width) * glyphShare).rounded()))
  }
}

/// A page's small card: History's wears the crop of its desktop's previews, a published one the still under its own
/// listener, a URL page the fill with §13's `link`, and one with no still the fill alone, as the shelf's card does. The
/// press darkens it as an icon's press darkens the squircle. Said by the tile it stands in, never by itself.
struct AppsSmallCard: View {
  let page: AppsThing
  let width: CGFloat

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: AppsSmallCardChrome.corner(width: width), style: .continuous)
    face
      .frame(width: width, height: AppsSmallCardChrome.height(width: width))
      .clipShape(shape)
      .overlay { shape.strokeBorder(ChromePalette.separator, lineWidth: AppIcon.hairline) }
      .overlay { AppsPressDim(outline: shape) }
      .accessibilityHidden(true)
  }

  @ViewBuilder private var face: some View {
    if page.isURLPage {
      Rectangle()
        .fill(ChromePalette.fill)
        .overlay {
          FieldGlyph(.link, size: AppsSmallCardChrome.glyph(width: width))
            .foregroundStyle(ChromePalette.inkSecondary)
        }
    } else {
      switch page {
      case .page(let row): AppsPreviewImage(app: row)
      case .published(let row), .app(let row): AppsServedPreviewImage(row: row)
      }
    }
  }
}

/// A thing's picture in a place off the shelf: an app's icon at the place's side, a page's small card at the place's
/// width. The one switch every such place draws through.
struct AppsThingPicture: View {
  let thing: AppsThing
  let place: AppsPicturePlace

  var body: some View {
    switch thing {
    case .app(let app): AppsAppIcon(app: app, side: place.icon)
    case .page, .published: AppsSmallCard(page: thing, width: place.card)
    }
  }

  /// The picture's corner, for the zoom's source: the squircle's for an app, the card's for a page.
  static func corner(_ thing: AppsThing, at place: AppsPicturePlace) -> CGFloat {
    thing.shape == .page
      ? AppsSmallCardChrome.corner(width: place.card) : AppIcon.corner(side: place.icon)
  }

  /// The picture's height: an icon's side, a card's height.
  static func height(_ thing: AppsThing, at place: AppsPicturePlace) -> CGFloat {
    thing.shape == .page ? AppsSmallCardChrome.height(width: place.card) : place.icon
  }
}

/// What VoiceOver says of a tile off the shelf after its title, as the shelf says it (DESIGN.md §8, AP-8): an app's
/// marks ("Serving", "Public"), and a URL page heard as a link; a page with its own file says its title alone.
struct AppsSpokenMarks: ViewModifier {
  let thing: AppsThing
  let isPublic: Bool

  func body(content: Content) -> some View {
    switch thing {
    case .app(let app):
      content.accessibilityValue(AppsMarkWords.spoken(app, isPublic: isPublic))
    case .page, .published:
      content.accessibilityAddTraits(thing.isURLPage ? .isLink : [])
    }
  }
}
