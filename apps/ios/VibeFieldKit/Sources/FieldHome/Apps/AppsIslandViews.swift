import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI
import UIKit

// A3 (2026-12-03; AP-D1 (a), AP-D4 (a), AP-D5 (a), AP-D6 (a), AP-D9 (a)) — what the shelf's islands draw: the island,
// its head with the expand, its apps as icons two rows at most, its pages as one row of cards you swipe that fades
// where the island's edge cuts it, and each card's seal, star and globe. The measures are `AppsIsland` and
// `AppsCardChrome`; the colours are the system's grouped ones and the kit's tokens. Nothing of it has been seen on a
// device.

/// What the shelf knows of each row beyond the row: who made it, and whether it is public. *(A3 also said which rows
/// are apps; since AP-3 (2026-12-04) the door a row comes from says it, `AppsThing`.)*
struct AppsShelfFacts: Sendable {
  let catalog: AgentCatalog
  /// AP-D9 (a): a thing anyone with its link can open, as the Mac's share says it (`AppsShareDoor`).
  let isPublic: @Sendable (AppsThing) -> Bool

  static let none = AppsShelfFacts(catalog: .empty, isPublic: { _ in false })
}

private struct AppsShelfFactsKey: EnvironmentKey {
  static let defaultValue = AppsShelfFacts.none
}

extension EnvironmentValues {
  var appsShelfFacts: AppsShelfFacts {
    get { self[AppsShelfFactsKey.self] }
    set { self[AppsShelfFactsKey.self] = newValue }
  }
}

/// The shelf's ground and its islands' paper.
enum AppsIslandPaint {
  /// The grouped grey by day, black by night (iOS's `systemGroupedBackground`).
  static let ground = Color(uiColor: .systemGroupedBackground)
  /// White by day, `#1C1C1E` by night: the paper (`--vf-chrome-solid`), which is iOS's grouped island too.
  static let island = ChromePalette.paper
  static let edge = Color(
    uiColor: UIColor { traits in
      traits.userInterfaceStyle == .dark
        ? UIColor(white: 1, alpha: AppsIsland.edgeNight) : UIColor(white: 0, alpha: AppsIsland.edgeDay)
    })
}

/// One island: its paper, its edge, and by day its two shadows.
struct AppsIslandBackground: ViewModifier {
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: AppsIsland.radius, style: .continuous)
    content
      .background {
        shape
          .fill(AppsIslandPaint.island)
          .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.04), radius: 1, y: 1)
          .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.05), radius: 9, y: 6)
      }
      .overlay { shape.strokeBorder(AppsIslandPaint.edge, lineWidth: AppsIsland.edge).allowsHitTesting(false) }
  }
}

/// An island's head: its glyph, its name, its count at the right, and the expand when its apps run past two rows.
struct AppsIslandHead: View {
  let island: AppsShelf.Island
  let open: Bool
  let onExpand: () -> Void

  var body: some View {
    HStack(spacing: AppsIsland.headParts) {
      glyph
      Text(island.title)
        .font(ChromeType.sans(AppsIsland.headName, .semibold))
        .foregroundStyle(ChromePalette.ink)
        .lineLimit(1)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: AppsIsland.headParts)
      Text(island.count)
        .font(ChromeType.sans(AppsIsland.headCount))
        .foregroundStyle(ChromePalette.inkTertiary)
        .lineLimit(1)
      if island.folds {
        Button(action: onExpand) {
          AppsMarkStroke(name: .chevron, size: AppsIsland.expandChevron, weight: 2)
            .rotationEffect(.degrees(open ? -90 : 90))
            .foregroundStyle(ChromePalette.inkSecondary)
            .frame(width: AppsIsland.expand, height: AppsIsland.expand)
            .background(Circle().fill(ChromePalette.fill))
        }
        .buttonStyle(.plain)
        .padding(.trailing, -4)
        .accessibilityLabel(open ? "Show fewer apps" : "Show all \(island.apps.count) apps")
      }
    }
    .frame(height: AppsIsland.headHeight)
  }

  @ViewBuilder private var glyph: some View {
    switch island.kind {
    case .favorites:
      AppsStarFilled(size: AppsIsland.headGlyph)
        .foregroundStyle(ChromePalette.inkSecondary)
    case .recent:
      AppsMarkStroke(name: .clock, size: AppsIsland.headGlyph)
        .foregroundStyle(ChromePalette.inkSecondary)
    case .project(_, let ink):
      let color = AppsIslandInk.of(ink)
      AppsMark(name: .folder)
        .fill(color.opacity(0.25))
        .overlay {
          AppsMark(name: .folder)
            .stroke(color, style: StrokeStyle(lineWidth: 1.8 * AppsIsland.headGlyph / 24, lineJoin: .round))
        }
        .frame(width: AppsIsland.headGlyph, height: AppsIsland.headGlyph)
        .accessibilityHidden(true)
    case .noProject, .matched:
      AppsMark(name: .folder)
        .stroke(ChromePalette.inkSecondary, style: StrokeStyle(lineWidth: 1.8 * AppsIsland.headGlyph / 24))
        .frame(width: AppsIsland.headGlyph, height: AppsIsland.headGlyph)
        .accessibilityHidden(true)
    }
  }
}

/// A project's ink as the head's folder wears it (§2.9: an ink is never text; here it is a mark).
enum AppsIslandInk {
  @MainActor static func of(_ ink: Int64?) -> Color {
    guard let ink else { return ChromePalette.inkSecondary }
    return Color(
      uiColor: UIColor { traits in
        let tone: SwarmColor = .projectInk(Int(ink), traits.userInterfaceStyle == .dark ? .dark : .light)
        return UIColor(red: CGFloat(tone.r), green: CGFloat(tone.g), blue: CGFloat(tone.b), alpha: 1)
      })
  }
}

/// The globe sticker (AP-D9 (a)): die-cut from the seal's paper, its globe in the public indigo.
struct AppsGlobeSticker: View {
  let side: CGFloat

  var body: some View {
    Circle()
      .fill(Color.white)
      .overlay {
        AppsMarkStroke(name: .globe, size: side * AppsCardChrome.globeMark, weight: 2.1)
          .foregroundStyle(AppsStickerPaint.globe)
      }
      .frame(width: side, height: side)
      .modifier(AppsStickerShadow())
      .rotationEffect(.degrees(AppsCardChrome.globeTilt))
      .accessibilityElement()
      .accessibilityLabel(AppsMarkWords.isPublic)
  }
}

/// The stickers' paper and ink, the same by day and by night (the paper is white on both).
enum AppsStickerPaint {
  /// The globe's indigo: iOS's indigo in its light look, which the page's `--pubk` is in both looks.
  static let globe = Color(uiColor: UIColor.systemIndigo.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)))
  /// The seal's mark: the paper's own ink.
  static let mark = Color(white: 0, opacity: 0.85)
}

/// The die-cut paper's lift: an edge of black at 12–14% and two small shadows.
struct AppsStickerShadow: ViewModifier {
  func body(content: Content) -> some View {
    content
      .shadow(color: .black.opacity(0.14), radius: 0.35)
      .shadow(color: .black.opacity(0.22), radius: 0.5, y: 0.8)
      .shadow(color: .black.opacity(0.16), radius: 2.5, y: 2)
  }
}

/// The seal (AP-D4 (a)): the maker's mark on die-cut sticker paper, tilted back.
struct AppsSeal: View {
  let maker: AppsMaker
  let side: CGFloat

  var body: some View {
    RoundedRectangle(cornerRadius: side * AppsCardChrome.sealCorner, style: .continuous)
      .fill(Color.white)
      .overlay {
        Group {
          switch maker {
          case .agent(let mark, _):
            AgentGlyph(mark: mark, letterSize: side * 0.5)
          case .file, .someAgent:
            FieldGlyph(.document, size: side * AppsCardChrome.sealMark)
          }
        }
        .foregroundStyle(AppsStickerPaint.mark)
        .frame(width: side * AppsCardChrome.sealMark, height: side * AppsCardChrome.sealMark)
      }
      .frame(width: side, height: side)
      .modifier(AppsStickerShadow())
      .rotationEffect(.degrees(AppsCardChrome.sealTilt))
      .accessibilityElement()
      .accessibilityLabel(maker.spoken)
  }
}

/// A favorite page's star on its disc (the page's `.pinmk`).
struct AppsStarDisc: View {
  var body: some View {
    Circle()
      .fill(Color.black.opacity(AppsCardChrome.starDiscOpacity))
      .overlay { AppsStarFilled(size: AppsCardChrome.star).foregroundStyle(Color.white) }
      .frame(width: AppsCardChrome.starDisc, height: AppsCardChrome.starDisc)
      .accessibilityElement()
      .accessibilityLabel(AppsMarkWords.favorite)
  }
}

/// A page's preview, aspect-filled from its top: the same image the icon was cropped from (MA-D10 (b)), now whole.
struct AppsPreviewImage: View {
  let app: IndexAppRow

  @Environment(\.appsIconSource) private var source
  @State private var image: UIImage?

  private var digest: String? { app.preview?.digest }
  private var held: Data? { digest.flatMap { source?.previews.images[$0] } }

  var body: some View {
    Rectangle()
      .fill(ChromePalette.fill)
      .overlay(alignment: .top) {
        if let image {
          Image(uiImage: image)
            .resizable()
            .scaledToFill()
        }
      }
      .clipped()
      .task(id: "\(digest ?? "")|\(source == nil ? 0 : 1)") { await want() }
      .onChange(of: held, initial: true) { _, bytes in image = bytes.flatMap(UIImage.init(data:)) }
      .accessibilityHidden(true)
  }

  private func want() async {
    guard let source, let digest, let url = MadeAppFacts.imageURL(app, sources: source.sources) else { return }
    await source.previews.want(digest: digest, url: url)
  }
}

/// AP-7d (2026-12-04) — a published page's preview: the still its desktop drew of it, served under its own listener
/// (`AppsServedPreview`), aspect-filled from its top; the fill until it stands.
struct AppsServedPreviewImage: View {
  let row: ArtifactViewRow

  @Environment(\.appsIconSource) private var source
  @State private var image: UIImage?

  private var still: AppsServedPreview? { AppsServedPreview.of(row) }
  private var held: Data? { still.flatMap { source?.previews.images[$0.key] } }

  var body: some View {
    Rectangle()
      .fill(ChromePalette.fill)
      .overlay(alignment: .top) {
        if let image {
          Image(uiImage: image)
            .resizable()
            .scaledToFill()
        }
      }
      .clipped()
      .task(id: "\(still?.key ?? "")|\(source == nil ? 0 : 1)") { await want() }
      .onChange(of: held, initial: true) { _, bytes in image = bytes.flatMap(UIImage.init(data:)) }
      .accessibilityHidden(true)
  }

  private func want() async {
    guard let source, let still else { return }
    await source.previews.want(digest: still.key, url: still.url)
  }
}

/// AP-7d (2026-12-04; DESIGN.md §8 "The phone's Apps", a URL page) — a URL page's face in its preview's place: the fill
/// holding §13's `link` over the site's host. It has no preview: VibeField keeps no file of it.
struct AppsLinkFace: View {
  /// The site's host, read from its link (`MadeAppFacts.host`); nil draws the glyph alone.
  let host: String?
  let width: CGFloat

  var body: some View {
    Rectangle()
      .fill(ChromePalette.fill)
      .overlay {
        VStack(spacing: AppsCardChrome.linkGap) {
          FieldGlyph(.link, size: AppsCardChrome.linkGlyph(width: width))
          if let host {
            Text(host)
              .font(ChromeType.sans(AppsCardChrome.hostSize(width: width), .semibold))
              .lineLimit(1)
              .truncationMode(.tail)
          }
        }
        .foregroundStyle(ChromePalette.inkSecondary)
        .padding(.horizontal, AppsCardChrome.linkSide)
      }
      .accessibilityHidden(true)
  }
}

/// A page on the shelf (AP-D1 (a)): its preview with the seal, the star and the globe, its title and its line, and the
/// long press an icon has. AP-7d (2026-12-04): a page of either kind (History's, or one its publish declared a page):
/// History's wears its preview crop from its desktop's previews, a published one the still under its own listener, and
/// a URL page its link's face (`AppsLinkFace`) and never the globe.
struct AppsPageCard: View {
  let page: AppsThing
  let width: CGFloat
  let meta: String
  /// A favorite page wears its star where it stands outside Favorites.
  let starred: Bool
  let away: Bool
  let zoom: Namespace.ID
  let source: String
  let onOpen: () -> Void
  let onKeep: (Bool) -> Void
  let onAbout: () -> Void

  @Environment(\.appsShelfFacts) private var facts

  var body: some View {
    let radius = AppsCardChrome.radius(width: width)
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    Button(action: onOpen) {
      VStack(alignment: .leading, spacing: 0) {
        preview(shape: shape)
        Text(page.title)
          .font(ChromeType.sans(AppsCardChrome.titleSize(width: width), .semibold))
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(AppsCardChrome.titleLines)
          .multilineTextAlignment(.leading)
          .padding(.top, AppsCardChrome.titleTop(width: width))
        Text(meta)
          .font(ChromeType.sans(AppsCardChrome.metaSize(width: width)))
          .foregroundStyle(ChromePalette.inkTertiary)
          .lineLimit(1)
          .padding(.top, 1)
      }
      .frame(width: width, alignment: .leading)
      .opacity(away ? AppIcon.awayOpacity : 1)
    }
    .buttonStyle(AppsPressStyle())
    .contentShape(.contextMenuPreview, shape)
    .contextMenu {
      ForEach(AppsTileAct.of(kept: page.kept), id: \.self) { act in
        Button(act.word) { perform(act) }
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel(page.title)
    // a URL page leaves VibeField for its site, as a link does (AP-7d)
    .accessibilityAddTraits(page.isURLPage ? .isLink : [])
  }

  @ViewBuilder private var face: some View {
    if page.isURLPage {
      AppsLinkFace(host: MadeAppFacts.host(page.link), width: width)
    } else {
      switch page {
      case .page(let row): AppsPreviewImage(app: row)
      case .published(let row), .app(let row): AppsServedPreviewImage(row: row)
      }
    }
  }

  private func preview(shape: RoundedRectangle) -> some View {
    let height = width / AppsCardChrome.aspect
    return face
      .frame(width: width, height: height)
      .clipShape(shape)
      .overlay { shape.strokeBorder(ChromePalette.separator, lineWidth: AppIcon.hairline) }
      .overlay { AppsPressDim(outline: shape) }
      .overlay(alignment: .bottomLeading) {
        let inset = AppsCardChrome.sealInset(width: width)
        AppsSeal(maker: AppsMaker.of(page, catalog: facts.catalog), side: AppsCardChrome.seal(width: width))
          .padding(.leading, inset)
          .padding(.bottom, inset)
      }
      .overlay(alignment: .topTrailing) {
        if starred {
          AppsStarDisc()
            .padding(.top, AppsCardChrome.starInset)
            .padding(.trailing, AppsCardChrome.starInset)
        }
      }
      .overlay(alignment: .bottomTrailing) {
        // a URL page is never shared (VibeField holds no file of it), so it never wears the globe
        if !page.isURLPage, facts.isPublic(page) {
          let inset = AppsCardChrome.globeInset(width: width)
          AppsGlobeSticker(side: AppsCardChrome.globe(width: width))
            .padding(.trailing, inset)
            .padding(.bottom, inset)
        }
      }
      .appsZoomSource(id: source, in: zoom, corner: AppsCardChrome.radius(width: width))
  }

  private func perform(_ act: AppsTileAct) {
    switch act {
    case .open: onOpen()
    case .keep: onKeep(true)
    case .stopKeeping: onKeep(false)
    case .about: onAbout()
    }
  }
}

/// A row of cards you swipe, bleeding to the island's edges, fading where the edge cuts it: at the right while more
/// is to swipe, at the left once it has been swiped.
struct AppsCardRow<Content: View>: View {
  @ViewBuilder let content: () -> Content

  @State private var fade = AppsRowFade()

  var body: some View {
    ScrollView(.horizontal) {
      HStack(alignment: .top, spacing: AppsIsland.rowGap) {
        content()
      }
      .padding(.horizontal, AppsIsland.insetSide)
      .padding(.bottom, 2)
      .scrollTargetLayout()
    }
    .scrollIndicators(.hidden)
    .scrollTargetBehavior(.viewAligned)
    .onScrollGeometryChange(for: AppsRowFade.self) { geometry in
      AppsRowFade(
        offset: geometry.contentOffset.x + geometry.contentInsets.leading,
        overflow: geometry.contentSize.width - geometry.containerSize.width)
    } action: { _, next in
      fade = next
    }
    .mask { AppsRowFadeMask(fade: fade) }
    .padding(.horizontal, -AppsIsland.insetSide)
  }
}

/// Where a row of cards stands in its swipe: which of its two ends fade.
struct AppsRowFade: Equatable {
  var left = false
  var right = false

  init() {}

  /// The page's rule: the left end fades once swiped past 2, the right end while more than 2 is left to swipe.
  init(offset: CGFloat, overflow: CGFloat) {
    left = offset > 2
    right = offset < overflow - 2
  }
}

/// The fade as a mask: opaque, going clear over the page's lengths at each end that fades.
struct AppsRowFadeMask: View {
  let fade: AppsRowFade

  var body: some View {
    GeometryReader { box in
      LinearGradient(stops: Self.stops(fade, width: box.size.width), startPoint: .leading, endPoint: .trailing)
    }
  }

  /// Opaque, going clear over the page's lengths at each end that fades.
  nonisolated static func stops(_ fade: AppsRowFade, width: CGFloat) -> [Gradient.Stop] {
    let width = max(width, 1)
    let edge = AppsIsland.fadeEdge / width
    let left: [Gradient.Stop] =
      fade.left
      ? [.init(color: .clear, location: edge), .init(color: .black, location: AppsIsland.fadeLeft / width)]
      : [.init(color: .black, location: 0)]
    let right: [Gradient.Stop] =
      fade.right
      ? [.init(color: .black, location: 1 - AppsIsland.fadeRight / width), .init(color: .clear, location: 1 - edge)]
      : [.init(color: .black, location: 1)]
    return left + right
  }
}

/// The words under a card's title: on a project's island, its day; in Favorites, Recent and the field's answer, its
/// project (its day when it has none).
enum AppsCardWords {
  static func meta(
    _ row: IndexAppRow, on kind: AppsShelf.Island.Kind, projects: [String: String], now: Date,
    calendar: Calendar = .current, locale: Locale = .current
  ) -> String {
    meta(.page(row), on: kind, projects: projects, now: now, calendar: calendar, locale: locale)
  }

  /// AP-7d (2026-12-04): the same for a page of either kind, by its project and its day (`AppsThing`).
  static func meta(
    _ page: AppsThing, on kind: AppsShelf.Island.Kind, projects: [String: String], now: Date,
    calendar: Calendar = .current, locale: Locale = .current
  ) -> String {
    switch kind {
    case .favorites, .recent, .matched:
      if let name = page.projectKey.flatMap({ projects[$0] }) { return name }
      return day(at: page.at, now: now, calendar: calendar, locale: locale)
    case .project, .noProject:
      return day(at: page.at, now: now, calendar: calendar, locale: locale)
    }
  }


  /// "Today", "Yesterday", else the day as "Nov 28" (with its year when it is not this year's).
  static func day(_ row: IndexAppRow, now: Date, calendar: Calendar = .current, locale: Locale = .current) -> String {
    day(at: MadeAppFacts.at(row), now: now, calendar: calendar, locale: locale)
  }

  /// The same for any epoch-ms instant (AP-4: a published app's version).
  static func day(at ms: Int64, now: Date, calendar: Calendar = .current, locale: Locale = .current) -> String {
    let at = Date(timeIntervalSince1970: TimeInterval(ms) / 1000)
    if calendar.isDate(at, inSameDayAs: now) { return "Today" }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(at, inSameDayAs: yesterday) {
      return "Yesterday"
    }
    var style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
      .month(.abbreviated).day()
    if calendar.component(.year, from: at) != calendar.component(.year, from: now) { style = style.year() }
    return at.formatted(style)
  }
}
