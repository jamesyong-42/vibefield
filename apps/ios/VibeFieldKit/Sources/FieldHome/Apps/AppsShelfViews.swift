import FieldAgents
import FieldDesign
import FieldProduct
import SwiftUI

// MA-6e — what the shelf draws (DESIGN.md §8 "The phone's Apps", MA-D9 A, D10 B, D11 A, D12 A): the shelf, the receded
// tab, the honest screen an app zooms to, and its glass row. How it looks and feels on a device is owed (P6).
// A3 (2026-12-03): the shelf stands on islands (`AppsIslandViews.swift`); its folders went with AP-D5 (a).

/// Where an icon finds its preview. Absent, an icon is its fallback.
struct AppsIconSource: Sendable {
  let previews: AppsPreviews
  let sources: [IndexAppsSource]
}

private struct AppsIconSourceKey: EnvironmentKey {
  static let defaultValue: AppsIconSource? = nil
}

extension EnvironmentValues {
  var appsIconSource: AppsIconSource? {
    get { self[AppsIconSourceKey.self] }
    set { self[AppsIconSourceKey.self] = newValue }
  }
}

private struct AppsPressedKey: EnvironmentKey {
  static let defaultValue = false
}

extension EnvironmentValues {
  /// Whether a finger is on the tile this view stands in (`AppsPressStyle`).
  var appsPressed: Bool {
    get { self[AppsPressedKey.self] }
    set { self[AppsPressedKey.self] = newValue }
  }
}

/// A tile under a finger (DESIGN.md §8 "The phone's Apps", "Under a finger"; item 419): the press reaches the tile's
/// icon, which darkens as a Home Screen icon does (`AppsPressDim`). Nothing scales, and the name does not change.
struct AppsPressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .contentShape(Rectangle())
      .environment(\.appsPressed, configuration.isPressed)
  }
}

/// The dark over what a finger is on: there at once, lifting when the finger goes (`AppsPress`).
struct AppsPressDim<Outline: Shape>: View {
  let outline: Outline

  @Environment(\.appsPressed) private var pressed

  var body: some View {
    outline
      .fill(Color.black.opacity(AppsPress.dim(pressed: pressed)))
      .animation(pressed ? nil : FieldMotion.plainEase(AppsPress.lifts), value: pressed)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}

/// What a long press lifts out of a tile: the icon alone, its squircle at the tile's top centre, never its name
/// (`AppIcon.lift`).
struct AppsIconLift: Shape {
  let side: CGFloat

  func path(in rect: CGRect) -> Path {
    RoundedRectangle(cornerRadius: AppIcon.corner(side: side), style: .continuous)
      .path(in: AppIcon.lift(in: rect, side: side))
  }
}

/// One app on the shelf: its icon with §8's marks, its name under it, and the long press. AP-3 (2026-12-04):
/// an app is a row of the `artifact.*` doors, and wears its dealt picture (`AppsAppIcon`); a page wears a card.
struct AppsTile: View {
  let app: ArtifactViewRow
  let side: CGFloat
  let away: Bool
  /// §8's cyan mark. No app wears it yet: the phone's news is the pages' (`AppsCues.read`).
  var unopened = false
  let zoom: Namespace.ID
  /// The key its icon carries for the zoom: the app's own when this is the icon asked (`AppsZoomSource`).
  let source: String
  let onOpen: () -> Void
  /// Keep (true) or Stop keeping (false), through the home (MA-3h, K4).
  let onKeep: (Bool) -> Void
  let onAbout: () -> Void

  var body: some View {
    Button(action: onOpen) {
      VStack(spacing: AppsShelfChrome.nameGap) {
        icon
        Text(app.title)
          .font(ChromeType.sans(AppsShelfChrome.nameSize))
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(AppsShelfChrome.nameLines)
          .multilineTextAlignment(.center)
      }
      .frame(maxWidth: .infinity, alignment: .top)
      .opacity(away ? AppIcon.awayOpacity : 1)
    }
    .buttonStyle(AppsPressStyle())
    // the system lifts the icon, as it lifts a Home Screen icon, and leaves the name where it is
    .contentShape(.contextMenuPreview, AppsIconLift(side: side))
    .contextMenu {
      ForEach(AppsTileAct.of(kept: app.kept), id: \.self) { act in
        Button(act.word) { perform(act) }
      }
    }
    .accessibilityLabel(app.title)
    // AP-3 (2026-12-04, §9's shelf words): the icon's marks, said after its name, "Serving" and "Public"
    .accessibilityValue(AppsMarkWords.spoken(app, isPublic: facts.isPublic(.app(app))))
  }

  private func perform(_ act: AppsTileAct) {
    switch act {
    case .open: onOpen()
    case .keep: onKeep(true)
    case .stopKeeping: onKeep(false)
    case .about: onAbout()
    }
  }

  @Environment(\.appsShelfFacts) private var facts

  private var icon: some View {
    AppsAppIcon(app: app, side: side)
      .overlay(alignment: .topTrailing) {
        if unopened {
          AppsUnopenedMark()
        } else if let live = AppsLiveDot.of(app) {
          AppsIconDot(fill: live.fill)
        }
      }
      .overlay(alignment: .bottomTrailing) {
        // AP-D9 (a): the globe sticker at the picture's bottom right, standing out past its corner
        if facts.isPublic(.app(app)) {
          AppsGlobeSticker(side: AppsCardChrome.globe(icon: side))
            .offset(x: AppsCardChrome.globeOut(icon: side), y: AppsCardChrome.globeOut(icon: side))
        }
      }
      .appsZoomSource(id: source, in: zoom, side: side)
  }
}

/// §8: an app you have not opened wears a 12 cyan dot, 3 outside the squircle, ringed 2 in the paper.
private struct AppsUnopenedMark: View {
  var body: some View {
    AppsIconDot(fill: ChromePalette.info)
  }
}

/// §8's dot at an icon's top right: 12, 3 outside the squircle, ringed 2 in the paper.
struct AppsIconDot: View {
  let fill: Color

  var body: some View {
    Circle()
      .fill(fill)
      .frame(width: AppIcon.dot, height: AppIcon.dot)
      .background {
        Circle()
          .fill(ChromePalette.paper)
          .frame(width: AppIcon.dot + 2 * AppIcon.dotRing, height: AppIcon.dot + 2 * AppIcon.dotRing)
      }
      .offset(x: AppIcon.dotOutside, y: -AppIcon.dotOutside)
      .accessibilityHidden(true)
  }
}

/// The shelf (A3, AP-D5 (a)): the search field, then every part on its own island over the grouped ground.
/// *(Until A3: App Library's grammar on paper, Recent, Kept, the projects as folders and the last group, MA-D9 A.)*
struct AppsShelfView: View {
  let reading: AppsFeed.Reading
  let door: AppsDoorModel
  let here: String
  let zoom: Namespace.ID
  /// What this account opened last, newest first, by `AppsThing.openKey` (`AppsRecentSource`).
  let opened: [String]
  let onOpen: (AppsThing) -> Void
  /// Adds a favorite or removes one through the home; what to say when the home did not take it (MA-3h, K4).
  let onKeep: @MainActor (AppsThing, Bool) async -> String?
  let onAbout: (AppsThing) -> Void

  @Environment(\.appsShelfFacts) private var facts
  @State private var words = ""
  /// The icon or card the last open was asked from: the one its screen zooms out of, and back into.
  @State private var asked: AppsZoomAsk?
  /// What the last favorite the home did not take says, until the next.
  @State private var keepWords: String?
  /// The islands whose apps stand all open (the expand), by island.
  @State private var expanded: Set<String> = []
  @FocusState private var searching: Bool

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private static let footSize: CGFloat = 13
  private static let lineSize: CGFloat = 15

  private var shelf: AppsShelf {
    AppsShelf(
      reading: .init(pages: reading.apps, apps: reading.live, sources: reading.sources, clipped: reading.clipped),
      projects: reading.projects, opened: opened, here: here)
  }

  private var tileColumns: [GridItem] {
    Array(repeating: GridItem(.flexible(), spacing: 0, alignment: .top), count: AppsShelfChrome.across)
  }

  var body: some View {
    let shelf = self.shelf
    ScrollView {
      VStack(alignment: .leading, spacing: AppsIsland.gap) {
        field
          .padding(.bottom, AppsIsland.underSearch - AppsIsland.gap)
        if let keepWords {
          Text(keepWords)
            .font(ChromeType.sans(Self.footSize))
            .foregroundStyle(ChromePalette.inkSecondary)
            .padding(.horizontal, AppsIsland.insetSide)
        }
        if !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          let found = AppsShelf.matched(AppsShelf.matching(words, in: shelf.things))
          if !found.isEmpty { island(found, shelf: shelf) }
        } else if shelf.isEmpty {
          emptyWords(shelf: shelf)
        } else {
          ForEach(shelf.readingLines, id: \.self) { line in
            Text(line)
              .font(ChromeType.sans(Self.footSize))
              .foregroundStyle(ChromePalette.inkSecondary)
              .padding(.horizontal, AppsIsland.insetSide)
          }
          ForEach(shelf.islands) { island($0, shelf: shelf) }
          foot(shelf)
        }
      }
      .padding(.horizontal, AppsIsland.side)
      .padding(.top, AppsShelfChrome.topInset)
      .padding(.bottom, AppsShelfChrome.cardShowing + AppsIsland.gap * 2)
    }
    .scrollIndicators(.hidden)
    .background(AppsIslandPaint.ground.ignoresSafeArea())
  }

  private var field: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass")
        .foregroundStyle(ChromePalette.inkSecondary)
        .accessibilityHidden(true)
      TextField(AppsShelfView.searchWords, text: $words)
        .font(ChromeType.sans(Self.lineSize))
        .foregroundStyle(ChromePalette.ink)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .focused($searching)
    }
    .padding(.horizontal, 16)
    .frame(height: AppsShelfChrome.searchHeight)
    .liquidGlassCapsule(interactive: false)
  }

  /// The field's words (A3: the shelf holds pages too; the page's "Search apps and pages").
  static let searchWords = "Search apps and pages"

  /// One island: its head, its apps two rows at most, then its pages as one row you swipe.
  private func island(_ island: AppsShelf.Island, shelf: AppsShelf) -> some View {
    let isOpen = expanded.contains(island.id)
    return VStack(alignment: .leading, spacing: 0) {
      if island.kind != .matched {
        AppsIslandHead(island: island, open: isOpen) { expand(island) }
          .padding(.top, -2)
          .padding(.bottom, AppsIsland.headGap)
      }
      if !island.apps.isEmpty {
        LazyVGrid(columns: tileColumns, spacing: AppsShelfChrome.rowGap) {
          ForEach(island.shown(open: isOpen)) { app in
            let thing = AppsThing.app(app)
            AppsTile(
              app: app, side: AppsShelfChrome.icon, away: shelf.away.contains(thing.id), zoom: zoom,
              source: AppsZoomSource.id(appKey: thing.id, at: island.place, asked: asked),
              onOpen: { open(thing, at: island.place) }, onKeep: { keep(thing, kept: $0) },
              onAbout: { onAbout(thing) })
          }
        }
      }
      if !island.pages.isEmpty {
        let width = island.wideCards ? AppsCardChrome.wide : AppsCardChrome.small
        AppsCardRow {
          ForEach(island.pages) { page in
            AppsPageCard(
              page: page, width: width,
              meta: AppsCardWords.meta(page, on: island.kind, projects: reading.projects, now: Date()),
              starred: page.kept && island.kind != .favorites, away: shelf.away.contains(page.appKey), zoom: zoom,
              source: AppsZoomSource.id(appKey: page.appKey, at: island.place, asked: asked),
              onOpen: { open(.page(page), at: island.place) }, onKeep: { keep(.page(page), kept: $0) },
              onAbout: { onAbout(.page(page)) })
          }
        }
        .padding(.top, island.apps.isEmpty ? 0 : AppsIsland.rowTop)
      }
    }
    .padding(.top, AppsIsland.insetTop)
    .padding(.horizontal, AppsIsland.insetSide)
    .padding(.bottom, AppsIsland.insetBottom)
    .frame(maxWidth: .infinity, alignment: .leading)
    .modifier(AppsIslandBackground())
    .animation(reduceMotion ? nil : AppBar.motion, value: isOpen)
  }

  private func expand(_ island: AppsShelf.Island) {
    if expanded.contains(island.id) { expanded.remove(island.id) } else { expanded.insert(island.id) }
  }

  /// An app is opened from the icon or card at `place`. That one takes the app's key first, so the screen zooms out
  /// of it and comes back into it, and not into the same app's standing on another island.
  private func open(_ thing: AppsThing, at place: AppsPlace) {
    searching = false
    asked = AppsZoomAsk(place: place, appKey: thing.id)
    onOpen(thing)
  }

  /// One mark, once; its words stand until the next.
  private func keep(_ thing: AppsThing, kept: Bool) {
    keepWords = nil
    Task { keepWords = await onKeep(thing, kept) }
  }

  private func foot(_ shelf: AppsShelf) -> some View {
    VStack(spacing: 4) {
      Text(shelf.foot)
      if shelf.clipped { Text(AppsShelf.clippedLine) }
    }
    .font(ChromeType.sans(Self.footSize))
    .foregroundStyle(ChromePalette.inkTertiary)
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .padding(.top, AppsIsland.gap)
  }

  /// Never a blank: what the shelf says when it has no apps to stand.
  @ViewBuilder
  private func emptyWords(shelf: AppsShelf) -> some View {
    VStack(spacing: 6) {
      if let line = AppsShelf.emptyLine(phase: reading.phase, here: here) {
        Text(line)
      }
      ForEach(shelf.readingLines, id: \.self) { Text($0) }
    }
    .font(ChromeType.sans(Self.lineSize))
    .foregroundStyle(ChromePalette.inkSecondary)
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .padding(.top, AppsIsland.gap * 2)
  }
}

/// The card's outline (DESIGN.md §8 "The phone's Apps"). The pages' bounds are the safe area, and the field draws
/// past them to the screen's edges (PG-4t). At rest the outline reaches `reach` past the bounds on every side and cuts
/// nothing. As a card it is the whole screen: from the screen's top, `top` above the bounds, its top corners rounded.
/// *(Corrected 2026-11-12, item 348: open, this cut the pages at their bounds, the safe area's top. The card is the
/// screen itself now, so its top is the screen's.)*
struct AppsCardShape: Shape {
  /// Past the bounds while whole: more than any safe-area inset (62 and 34 on an iPhone 17 Pro).
  static let reach: CGFloat = 200

  var radius: CGFloat
  /// The screen's top above the bounds: the safe area's top inset.
  let top: CGFloat
  /// Whole: nothing is cut.
  let whole: Bool

  init(card: AppsPull.Card, safeTop: CGFloat) {
    radius = card.radius
    top = max(0, safeTop)
    whole = card == .rest
  }

  var animatableData: CGFloat {
    get { radius }
    set { radius = newValue }
  }

  func path(in rect: CGRect) -> Path {
    let reach = Self.reach
    let reached =
      whole
      ? rect.insetBy(dx: -reach, dy: -reach)
      : CGRect(x: rect.minX, y: rect.minY - top, width: rect.width, height: rect.height + top + reach)
    return UnevenRoundedRectangle(topLeadingRadius: radius, topTrailingRadius: radius, style: .continuous)
      .path(in: reached)
  }
}

/// Where the card is drawn: smaller about the screen's top centre, and lower. For drawing only (`ignoredByLayout`):
/// the pages keep the screen's own safe area and their own layout while the card moves, so the card and what is in it
/// are one picture. A transform the layout reads (`offset`, `scaleEffect`) moves the pages out of the status bar's
/// inset and lays them out again inside the card, at every step of the finger (item 348's screenshot, 2026-11-12).
struct AppsCardPlace: GeometryEffect {
  var scale: CGFloat
  var offset: CGFloat
  let top: CGFloat

  var animatableData: AnimatablePair<CGFloat, CGFloat> {
    get { AnimatablePair(scale, offset) }
    set {
      scale = newValue.first
      offset = newValue.second
    }
  }

  func effectValue(size: CGSize) -> ProjectionTransform {
    let place = CGAffineTransform(translationX: size.width / 2, y: offset - top)
      .scaledBy(x: scale, y: scale)
      .translatedBy(x: -size.width / 2, y: top)
    return ProjectionTransform(place)
  }
}

extension AppsShelfChrome {
  /// The card's lift off the shelf, cast up and about it: `0 -6px 64px`, black at 30% by day and 60% by night.
  static let cardShadow = ChromeShadow(color: cardShade(day: 0.30, night: 0.60), radius: 32, y: -6)
  /// Its contact with the shelf, close about its edge: `0 -1px 10px`, black at 16% by day and 45% by night.
  static let cardContact = ChromeShadow(color: cardShade(day: 0.16, night: 0.45), radius: 5, y: -1)
  /// Its edge, a hairline in the ink at 10%, so a white page reads as a card on the white shelf.
  static let cardEdgeOpacity: Double = 0.10
  static let cardEdge: CGFloat = 1
  /// Under the grabber's ink, the paper at 55%: the grabber shows on a dark page (Chat's night) as on a light one.
  static let grabberUnder: Double = 0.55

  private static func cardShade(day: CGFloat, night: CGFloat) -> Color {
    Color(UIColor { traits in UIColor(white: 0, alpha: traits.userInterfaceStyle == .dark ? night : day) })
  }
}

/// The one card the three tabs and their bar stand in (item 348). At rest it is the whole screen. Pulled, it follows
/// the finger down while it shrinks and rounds toward the card at the foot, under its shadow. Open, it is that card,
/// 106 of it showing: pushing it up, or tapping it, goes back. It reads the door's model in its own body, so a pull
/// redraws the card and not the home screen.
struct AppsCard: ViewModifier {
  let door: AppsDoorModel
  /// The pages' height, the safe area's.
  let bounds: CGFloat
  let safeTop: CGFloat
  let onBack: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private static let grabberTop: CGFloat = 8
  /// How far up a push has to go.
  private static let back: CGFloat = 12

  func body(content: Content) -> some View {
    let open = door.shelfOpen
    let card = AppsPull.Card.standing(
      open: open, peeking: door.peeking, drag: door.drag, bounds: bounds, safeTop: safeTop)
    let shape = AppsCardShape(card: card, safeTop: safeTop)
    let lift = AppsShelfChrome.cardShadow
    let contact = AppsShelfChrome.cardContact
    content
      // at rest it cuts nothing: the field stays full-bleed under the status bar and the home indicator
      .clipShape(shape)
      .background {
        if card.shade > 0 {
          // the pages' own ground, so the field's dissolve under the Stories row shows what it shows at rest
          shape
            .fill(FieldPalette.panelBackground)
            .shadow(color: contact.color, radius: contact.radius, y: contact.y)
            .shadow(color: lift.color, radius: lift.radius, y: lift.y)
            .opacity(card.shade)
        }
      }
      .overlay {
        if card.shade > 0 {
          shape
            .stroke(ChromePalette.ink.opacity(AppsShelfChrome.cardEdgeOpacity), lineWidth: AppsShelfChrome.cardEdge)
            .opacity(card.shade)
            .allowsHitTesting(false)
        }
      }
      .allowsHitTesting(!open)
      .overlay(alignment: .top) {
        if card.shade > 0 {
          Capsule()
            .fill(ChromePalette.ink.opacity(AppsShelfChrome.grabberOpacity))
            .background(Capsule().fill(ChromePalette.paper.opacity(AppsShelfChrome.grabberUnder)))
            .frame(width: AppsShelfChrome.grabberWidth, height: AppsShelfChrome.grabberHeight)
            // from the card's top, which is the screen's
            .offset(y: Self.grabberTop - max(0, safeTop))
            .opacity(card.shade)
            .accessibilityHidden(true)
        }
      }
      .modifier(AppsCardPlace(scale: card.scale, offset: card.offset, top: max(0, safeTop)).ignoredByLayout())
      // the card is drawn at the foot and laid out where it was, so what takes its touches stands here, at the foot
      .overlay(alignment: .bottom) {
        if open {
          Color.clear
            .frame(height: AppsShelfChrome.cardShowing)
            .contentShape(Rectangle())
            .ignoresSafeArea(.container, edges: .bottom)
            .onTapGesture { goBack() }
            .gesture(
              DragGesture(minimumDistance: Self.back).onEnded { value in
                if value.translation.height <= -Self.back { goBack() }
              }
            )
            .accessibilityElement()
            .accessibilityLabel("Back")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(.default) { goBack() }
        }
      }
      .animation(reduceMotion ? nil : AppBar.motion, value: open)
      .animation(reduceMotion ? nil : AppBar.motion, value: door.peeking)
  }

  /// A push up or a tap on the card goes back to the tab. *(Until A3 it closed an open folder first, item 419; the
  /// folders went with AP-D5 (a).)*
  private func goBack() {
    onBack()
  }
}

/// What an app zooms to: its icon at 92 over its state's words, its one act, and the glass row. Since MA-5b-1 the open
/// app stands on it too (`AppsOpenScreen`): its face above the row, and the page itself while it serves.
/// A4 (2026-12-03): the row is the frame as ruled (`AppsFrame.swift`): the name opens the app's card, the star stands
/// after it, ⋯ holds the verbs, the bands take the page's colours, and a scroll down folds the row to a pill.
struct AppsAppScreen: View {
  /// AP-4 (2026-12-04): the frame holds a thing of either kind, an app or a page.
  let thing: AppsThing
  let honest: AppsHonest
  let about: AppsAbout
  let desktop: String
  let onClose: () -> Void
  /// MA-5b-1 — what stands above the row while the app opens; nil: the honest screen, as before 5b.
  var face: AppsOpenFace?
  /// MA-5b-1 — the open app's page, while `face` is `.page` (made only in a build that compiles the web host).
  var page: AnyView?
  /// MA-5b-1 — ···'s Reload, while a page stands.
  var onReload: (() -> Void)?
  /// A4 — the star: Keep renamed (AW-D7 (a)), through the keep door; what to say when the home did not take it.
  var onStar: (@MainActor (Bool) async -> String?)?
  /// A4 — the app's card's share, made when the card opens (PB-D8 (a): the phone asks the Mac).
  var makeShare: (@MainActor () -> AppsShareModel)?
  /// A4 — the card's maker line and its foot.
  var agent: String?
  var foot: String = ""
  /// A4 — the page's own colours at its edges (AW-D3 (a)), and whether a scroll down has folded the row.
  var colors = AppsPageColors()
  var folded = false
  var onUnfold: (() -> Void)?
  /// A4 — ⋯'s doors that answer nothing yet.
  var doors = AppsFrameDoors.notYet
  /// AP-4 — ⋯'s Versions for a published app (`artifact.versions`); nil offers none.
  var makeVersions: (@MainActor () -> AppsVersionsModel)?

  @Environment(\.openURL) private var openURL
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showsAbout = false
  /// The card's share while the card stands.
  @State private var card: AppsShareModel?
  /// The star as last pressed, until the door's next page agrees; nil: the row's own.
  @State private var pressed: Bool?
  /// What the last press the home did not take says, until the next.
  @State private var starWords: String?
  /// ⋯'s Versions while its sheet stands.
  @State private var versionsShown: AppsVersionsModel?

  private static let titleSize: CGFloat = 20
  private static let detailSize: CGFloat = 15
  private static let actSize: CGFloat = 16
  private static let gap: CGFloat = 14

  private var isPage: Bool { face?.isPage == true && page != nil }
  private var starOn: Bool { pressed ?? thing.kept }
  private var isPublic: Bool { thing.isPublic || (card?.card.isPublic ?? false) }
  /// AW-D3 (a): the bands while the page stands, else the paper.
  private var topBand: Color { band(colors.topBand) }
  private var bottomBand: Color { band(colors.bottomBand) }

  private func band(_ color: UIColor?) -> Color {
    guard isPage, let color else { return ChromePalette.paper }
    return Color(uiColor: color)
  }
  /// The row's ink follows the bottom band; with no band of the page's, the phone's own look.
  private var rowScheme: ColorScheme? {
    guard isPage, let band = colors.bottomBand else { return nil }
    return AppsBandInk.scheme(on: band)
  }

  var body: some View {
    ZStack(alignment: .bottom) {
      bottomBand.ignoresSafeArea()
      if isPage, let page {
        // P3: the page's layout ends above the row (above the pill once folded), so the row never covers the
        // page's own controls.
        page
          .padding(.bottom, folded ? AppsFrameChrome.foldedFoot : AppsGlassRow.height + AppsGlassRow.side)
      } else {
        state
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .padding(.horizontal, AppsGlassRow.side)
          .background(ChromePalette.paper)
      }
      frame
        .padding(.horizontal, AppsGlassRow.side)
        .padding(.bottom, AppsGlassRow.side)
    }
    .overlay(alignment: .top) {
      // the status bar's band, the page's top colour (AW-D3 (a))
      topBand.frame(height: 0).ignoresSafeArea(edges: .top)
    }
    .ignoresSafeArea(.container, edges: .bottom)
    .animation(reduceMotion ? nil : AppBar.motion, value: folded)
    .onChange(of: thing.kept) { _, kept in
      if pressed == kept { pressed = nil }
    }
    .sheet(isPresented: $showsAbout) {
      AppsAboutSheet(about: about)
        .presentationDetents([.medium])
    }
    .sheet(item: $versionsShown) { model in
      AppsVersionsSheet(model: model, desktop: desktop)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
    .sheet(item: $card) { share in
      AppsAppCard(thing: thing, agent: agent, desktop: desktop, foot: foot, share: share)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
  }

  /// The face above the row: the honest screen unless the open app says otherwise.
  @ViewBuilder private var state: some View {
    switch face ?? .honest(honest) {
    case .icon, .page:
      // `.page` with no page: a build without the web host, which never serves.
      AppsThingIcon(thing: thing, side: AppIcon.honestSide)
    case .opening(let words):
      VStack(spacing: Self.gap) {
        AppsThingIcon(thing: thing, side: AppIcon.honestSide)
        Text(words)
          .font(ChromeType.sans(Self.detailSize))
          .foregroundStyle(ChromePalette.inkSecondary)
          .multilineTextAlignment(.center)
      }
    case .honest(let honest):
      honestState(honest)
    }
  }

  private func honestState(_ honest: AppsHonest) -> some View {
    VStack(spacing: Self.gap) {
      AppsThingIcon(thing: thing, side: AppIcon.honestSide)
      Text(honest.title)
        .font(ChromeType.sans(Self.titleSize, .semibold))
        .foregroundStyle(ChromePalette.ink)
        .multilineTextAlignment(.center)
      if let detail = honest.detail {
        Text(detail)
          .font(ChromeType.sans(Self.detailSize))
          .foregroundStyle(ChromePalette.inkSecondary)
          .multilineTextAlignment(.center)
      }
      if let act = honest.act {
        Button(act.word) { open(act) }
          .font(ChromeType.sans(Self.actSize, .semibold))
          .foregroundStyle(ChromePalette.ink)
          .buttonStyle(.plain)
      }
    }
  }

  /// The row, or the pill it folds to, and over it what a press the home did not take says.
  private var frame: some View {
    ZStack(alignment: .bottom) {
      row
        .opacity(folded ? 0 : 1)
        .scaleEffect(folded && !reduceMotion ? 0.97 : 1, anchor: .bottom)
        .offset(y: folded && !reduceMotion ? 10 : 0)
        .allowsHitTesting(!folded)
        .accessibilityHidden(folded)
      pill
        .opacity(folded ? 1 : 0)
        .scaleEffect(folded || reduceMotion ? 1 : 0.9, anchor: .bottom)
        .offset(y: folded || reduceMotion ? 0 : 8)
        .allowsHitTesting(folded)
        .accessibilityHidden(!folded)
    }
    .overlay(alignment: .top) {
      if let starWords {
        Text(starWords)
          .font(ChromeType.sans(13))
          .foregroundStyle(ChromePalette.ink)
          .multilineTextAlignment(.center)
          .padding(.horizontal, 14)
          .padding(.vertical, 8)
          .liquidGlassCapsule(interactive: false)
          .offset(y: -(AppsGlassRow.height / 2 + 26))
      }
    }
    .environment(\.colorScheme, rowScheme ?? colorSchemeNow)
  }

  @Environment(\.colorScheme) private var colorSchemeNow

  private var row: some View {
    HStack(spacing: AppsGlassRow.capsuleGap) {
      Button(action: onClose) {
        Image(systemName: "xmark")
          .foregroundStyle(ChromePalette.ink)
          .frame(width: AppsGlassRow.circle, height: AppsGlassRow.circle)
      }
      .buttonStyle(.plain)
      .liquidGlassCircle()
      .accessibilityLabel("Close")

      capsule

      Menu {
        ForEach(verbs, id: \.self) { verb in
          Button(verb.word) { perform(verb) }
        }
      } label: {
        Image(systemName: "ellipsis")
          .foregroundStyle(ChromePalette.ink)
          .frame(width: AppsGlassRow.circle, height: AppsGlassRow.circle)
      }
      .liquidGlassCircle()
      .accessibilityLabel("More")
    }
    .frame(height: AppsGlassRow.height)
  }

  /// The capsule (AW-D1 (a), AW-D6 (a)): the name's button, which opens the card, then the star at its end.
  private var capsule: some View {
    HStack(spacing: 0) {
      Button(action: openCard) {
        HStack(spacing: 8) {
          AppsThingIcon(thing: thing, side: AppsGlassRow.capsuleIcon)
          VStack(alignment: .leading, spacing: 1) {
            Text(thing.title)
              .font(ChromeType.sans(AppsGlassRow.nameSize, .semibold))
              .foregroundStyle(ChromePalette.ink)
              .lineLimit(1)
            HStack(spacing: 4) {
              if isPublic {
                // a shared app says Public by its desktop; a private one says nothing (AW, ruled 12-02)
                AppsMarkStroke(name: .globe, size: AppsGlassRow.osMark, weight: 2.2)
                Text("\(AppsShareWords.publicWord) · \(desktop)")
                  .font(ChromeType.sans(AppsGlassRow.desktopSize))
                  .lineLimit(1)
              } else {
                // The row carries no platform yet: "a plain screen, never a guess" (DeviceMark).
                DeviceMark(os: .unknown, size: AppsGlassRow.osMark)
                Text(desktop)
                  .font(ChromeType.sans(AppsGlassRow.desktopSize))
                  .lineLimit(1)
              }
            }
            .foregroundStyle(ChromePalette.inkTertiary)
          }
          Spacer(minLength: 0)
        }
        .padding(.leading, AppsFrameChrome.nameLead)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("\(thing.title): its card")
      .disabled(makeShare == nil)

      if onStar != nil {
        AppsStarButton(on: starOn) { pressStar() }
      }
    }
    .padding(.trailing, onStar == nil ? 0 : AppsFrameChrome.starTrail)
    .frame(maxWidth: .infinity)
    .frame(height: AppsGlassRow.height)
    .liquidGlassCapsule(interactive: false)
  }

  /// The folded row (§8: "a small title pill, 30 tall with the name at 13/600"): a tap brings the row back.
  private var pill: some View {
    Button {
      onUnfold?()
    } label: {
      Text(thing.title)
        .font(ChromeType.sans(AppsFrameChrome.pillName, .semibold))
        .foregroundStyle(ChromePalette.ink)
        .lineLimit(1)
        .padding(.horizontal, AppsFrameChrome.pillPad)
        .frame(height: AppsFrameChrome.pillHeight)
        .liquidGlassCapsule(interactive: false)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(thing.title)
  }

  private var verbs: [AppsFrameVerb] {
    AppsFrameVerb.of(
      page: onReload != nil, versions: doors.versions || makeVersions != nil, openOn: doors.openOn ? desktop : nil,
      hosted: honest.act?.host)
  }

  private func perform(_ verb: AppsFrameVerb) {
    switch verb {
    case .reload: onReload?()
    case .about: showsAbout = true
    case .openIn: if let act = honest.act { open(act) }
    case .versions: versionsShown = makeVersions?()
    case .openOn: break
    }
  }

  private func openCard() {
    guard let makeShare else { return }
    card = makeShare()
  }

  /// One press, sent once; the star turns at once and stands until the door's next page agrees, or turns back with
  /// its words if the home did not take it.
  private func pressStar() {
    guard let onStar else { return }
    let next = !starOn
    pressed = next
    starWords = nil
    Task { @MainActor in
      if let words = await onStar(next) {
        pressed = nil
        starWords = words
      }
    }
  }

  private func open(_ act: AppsHonest.Act) {
    guard let url = URL(string: act.url) else { return }
    openURL(url)
  }
}

/// About this app (§9). Its link to the session in History arrives with MA-5's open.
struct AppsAboutSheet: View {
  let about: AppsAbout

  private static let titleSize: CGFloat = 20
  private static let lineSize: CGFloat = 15

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(about.title)
        .font(ChromeType.sans(Self.titleSize, .semibold))
        .foregroundStyle(ChromePalette.ink)
      Group {
        if let madeBy = about.madeBy { Text(madeBy) }
        if let project = about.project { Text(project) }
        Text(about.desktop)
        Text(Date(timeIntervalSince1970: TimeInterval(about.at) / 1000), format: .dateTime.day().month().year())
        if let noPreview = about.noPreview { Text(noPreview) }
      }
      .font(ChromeType.sans(Self.lineSize))
      .foregroundStyle(ChromePalette.inkSecondary)
      Spacer(minLength: 0)
    }
    .padding(AppsGlassRow.side)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(ChromePalette.paper.ignoresSafeArea())
  }
}

extension View {
  /// The icon an app's screen zooms out of, and back into (item 419): the squircle itself, at its own corner, so the
  /// screen leaves and returns in the icon's shape and not as a square over it. Every source of the zoom is named
  /// here, in one place.
  func appsZoomSource(id: String, in zoom: Namespace.ID, side: CGFloat) -> some View {
    appsZoomSource(id: id, in: zoom, corner: AppIcon.corner(side: side))
  }

  /// A3: a page's card is a source too, its preview at its own corner.
  func appsZoomSource(id: String, in zoom: Namespace.ID, corner: CGFloat) -> some View {
    matchedTransitionSource(id: id, in: zoom) { source in
      source.clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
    }
  }

  /// The app's screen zooms out of the row's icon; under Reduce Motion the system's own presentation stands (M6's fade
  /// is the cover's own, and `AppsGlassRow.reducedFade` is its measure).
  @ViewBuilder
  func appsZoomDestination(sourceID: String, in zoom: Namespace.ID, reduced: Bool) -> some View {
    if reduced {
      self
    } else {
      navigationTransition(.zoom(sourceID: sourceID, in: zoom))
    }
  }
}
