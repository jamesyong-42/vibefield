import FieldDesign
import FieldProduct
import SwiftUI
import UIKit

// MA-6c — what MA-D7's two slots hold (DESIGN.md §8 "The phone's Apps", as amended by SE-D3): the strip above the switch
// before any word, and the group first in Everything once a word is typed. An icon is its fallback until 6e's previews.
// AP-8 (2026-12-05; AT-D5 (a)): the strip holds every thing the shelf holds, History's pages, the published pages and
// the apps, each in its own shape (`AppsThingPicture`): an app's icon, a page's small card. Everything's group stays
// History's (its door's `q`), each page on its small card.

/// The strip: **Apps**, the Recent row and **All apps**. Absent only when the phone holds nothing (Q7, decided
/// 2026-11-09; AP-8: the apps' door's things count too).
struct AppsStripContent: Equatable {
  let head: String
  let all: String
  let recent: [AppsThing]
  /// The ids (`AppsThing.id`) of things whose desktop is away: listed and greyed.
  let away: Set<String>

  /// - Parameter opened: Recent's record by open key, as the shelf reads it (`AppsRecentSource`).
  static func of(reading: AppsFeed.Reading, opened: [String], here: String) -> AppsStripContent? {
    let shelf = AppsShelf(
      reading: .init(pages: reading.apps, apps: reading.live, sources: reading.sources, clipped: reading.clipped),
      projects: reading.projects, opened: opened, here: here)
    guard !shelf.things.isEmpty else { return nil }
    // A3: the strip keeps its four (what was opened heading them, the newest after); the shelf's Recent is AP-D8 (a)'s
    return AppsStripContent(
      head: "Apps", all: "All apps", recent: AppsShelf.strip(shelf.things, opened: opened), away: shelf.away)
  }
}

/// Everything's **Apps** group: the titles that hold the typed words.
struct AppsSearchGroup: Equatable {
  struct Row: Equatable, Identifiable {
    let app: IndexAppRow
    let desktop: String
    let away: Bool

    var id: String { app.appKey }
  }

  let head: String
  let rows: [Row]

  /// Absent with no matches, and while the door's answer is to other words than the ones typed.
  static func of(reading: AppsFeed.Reading, words: String, here: String) -> AppsSearchGroup? {
    guard !reading.matches.isEmpty, reading.matchWords == words else { return nil }
    let rows = reading.matches.map { app -> Row in
      let source = MadeAppFacts.source(of: app, in: reading.sources)
      return Row(app: app, desktop: MadeAppFacts.desktop(source, here: here), away: MadeAppFacts.away(source))
    }
    return AppsSearchGroup(head: "Apps", rows: rows)
  }
}

/// MA-6's gate (decided 2026-11-09, A + B): nothing inert lands. Until 6e draws the shelf, an app's tap and
/// **All apps** had nowhere to go, so the sheet mounted neither the strip nor the group. The shelf is drawn now.
enum AppsShelfGate {
  static let drawn = true
}

extension AppsStripContent {
  /// What the sheet mounts before any word.
  static func inSheet(reading: AppsFeed.Reading, opened: [String], here: String) -> AppsStripContent? {
    guard AppsShelfGate.drawn else { return nil }
    return of(reading: reading, opened: opened, here: here)
  }
}

extension AppsSearchGroup {
  /// What the sheet mounts first in Everything once a word is typed.
  static func inSheet(reading: AppsFeed.Reading, words: String, here: String) -> AppsSearchGroup? {
    guard AppsShelfGate.drawn else { return nil }
    return of(reading: reading, words: words, here: here)
  }
}

/// The strip above the switch: the page's section head over Recent's four across.
struct AppsStripView: View {
  let content: AppsStripContent
  let zoom: Namespace.ID
  let onOpen: (AppsThing) -> Void
  let onAll: () -> Void

  @Environment(\.appsShelfFacts) private var facts

  /// The page's `.more` and its grid's column gap.
  private static let allSize: CGFloat = 15
  private static let columnGap: CGFloat = 6
  /// The name's distance under its icon: the page's `.nm`.
  private static let nameGap: CGFloat = 5

  var body: some View {
    VStack(alignment: .leading, spacing: AppsShelfChrome.rowGap) {
      HStack(alignment: .firstTextBaseline) {
        Text(content.head)
          .font(ChromeType.sans(AppsShelfChrome.headSize, .semibold))
          .foregroundStyle(ChromePalette.ink)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 0)
        Button(content.all, action: onAll)
          .font(ChromeType.sans(Self.allSize, .semibold))
          .foregroundStyle(ChromePalette.inkSecondary)
          .buttonStyle(.plain)
      }
      HStack(alignment: .top, spacing: Self.columnGap) {
        ForEach(content.recent) { app in
          tile(app)
        }
        ForEach(0..<max(0, AppsShelfChrome.across - content.recent.count), id: \.self) { _ in
          Color.clear.frame(maxWidth: .infinity, maxHeight: 0)
        }
      }
    }
    .padding(.horizontal, SearchSheet.headInset)
    .padding(.top, SearchSheet.headInset)
  }

  /// AP-8: an app's icon at 60, or a page's card 76 wide with its foot on the icons' foot; the name under either.
  private func tile(_ thing: AppsThing) -> some View {
    Button {
      onOpen(thing)
    } label: {
      VStack(spacing: Self.nameGap) {
        AppsThingPicture(thing: thing, place: .strip)
          .opacity(content.away.contains(thing.id) ? AppIcon.awayOpacity : 1)
          .appsZoomSource(id: thing.id, in: zoom, corner: AppsThingPicture.corner(thing, at: .strip))
          .frame(height: AppsShelfChrome.icon, alignment: .bottom)
        Text(thing.title)
          .font(ChromeType.sans(AppsShelfChrome.nameSize, .semibold))
          .foregroundStyle(ChromePalette.inkSecondary)
          .multilineTextAlignment(.center)
          .lineLimit(AppsShelfChrome.nameLines)
      }
      .frame(maxWidth: .infinity)
      .contentShape(Rectangle())
    }
    // the shelf's own press (item 419): the icon, or the card, darkens under a finger
    .buttonStyle(AppsPressStyle())
    .accessibilityLabel(thing.title)
    .modifier(AppsSpokenMarks(thing: thing, isPublic: facts.isPublic(thing)))
  }
}

/// Everything's **Apps** group, first among its results, in the sheet's own rows.
struct AppsSearchGroupView: View {
  let group: AppsSearchGroup
  let zoom: Namespace.ID
  let terms: [String]
  let onOpen: (IndexAppRow) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: SearchSheet.rowGap) {
      Text(group.head)
        .font(ChromeType.sans(13, .semibold))
        .foregroundStyle(ChromePalette.inkSecondary)
        .padding(.leading, SearchSheet.rowLeading)
        .accessibilityAddTraits(.isHeader)
      ForEach(group.rows) { row in
        Button {
          onOpen(row.app)
        } label: {
          label(row)
        }
        .buttonStyle(.plain)
      }
    }
  }

  private func label(_ row: AppsSearchGroup.Row) -> some View {
    let page = AppsThing.page(row.app)
    return HStack(spacing: SearchSheet.rowParts) {
      // AP-8: a page's small card, 40 wide, where an icon stood at 32
      AppsThingPicture(thing: page, place: .search)
        .appsZoomSource(id: page.id, in: zoom, corner: AppsThingPicture.corner(page, at: .search))
        .opacity(row.away ? AppIcon.awayOpacity : 1)
      VStack(alignment: .leading, spacing: SearchSheet.rowStack) {
        Text(SearchSheet.marked(row.app.title, terms: terms, size: 16, weight: .semibold, ink: ChromePalette.ink))
          .lineLimit(1)
        Text(row.desktop)
          .font(ChromeType.sans(13))
          .foregroundStyle(ChromePalette.inkSecondary)
          .lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .padding(.vertical, SearchSheet.rowVertical)
    .padding(.leading, SearchSheet.rowLeading)
    .padding(.trailing, SearchSheet.rowTrailing)
    .contentShape(RoundedRectangle(cornerRadius: SearchSheet.rowRadius, style: .continuous))
  }
}
