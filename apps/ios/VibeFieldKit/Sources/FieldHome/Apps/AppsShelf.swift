import FieldProduct
import Foundation

// MA-6a — the phone's shelf as a value. The door has folded already (MA-D4), so nothing here folds; a row seen on two
// pages counts once.
// A3 (2026-12-03; AP-D1 (a), AP-D5 (a), AP-D6 (a), AP-D8 (a)) — the shelf the Mac and the phone share: every part on
// its own island. Favorites first (the favorite apps, then a row of the favorite pages), Recent under it (what you
// opened last, favorites left out: a row of apps and a row of pages), then each project, newest first, its apps as
// icons and its pages as one row you swipe, and last the things with no project. *(Until A3: Recent, Kept, the
// projects as folders, then the apps with no project, MA-D9 A. AP-D5 (a) puts each project on an island of its own,
// so the folders went.)* A favorite is today's keep (AW-D7 (a)): the door's `kept`.
// AP-3 (2026-12-04): the islands hold both doors' rows, apps (`artifact.subscribe`) as icons and pages
// (`index.apps.*`) as cards. An app's row carries no project (`ArtifactView` names none), so every app stands on the
// last island, No project, as on the Mac: placing it under a project would be a guess.
// *Corrected 2026-12-04 (AP-3, as the Mac's shelf since PB-1's `published` says where an app was made):* a PUBLISHED
// app's row carries the project of the session that last published it (`published.projectKey`, joined by the home's
// door), so it stands on that project's island, its icon before the island's pages, as a page stands by its project. An
// app with none, or with a project this phone has no name for, stays on No project: an island is never drawn without
// its name.
// AP-7d (2026-12-04; AP-D1 of Apps and Pages as decided that day: an app and a page are two kinds, declared at
// publish): the cards are every page, History's AND each row of the apps' door its publish declared a page
// (`AppsThing.of`), newest first together; the icons are the apps' door's other rows. A published page stands on its
// project's island by a published app's rule. A URL page (no file kept, only its link) is never greyed for its
// desktop: the site does not need it.

struct AppsShelf: Equatable {
  /// What the doors answered: every page walked, and the home's newest list of apps.
  struct Reading: Equatable {
    let pages: [IndexAppRow]
    var apps: [ArtifactViewRow] = []
    let sources: [IndexAppsSource]
    let clipped: Bool
  }

  /// One island: a head, its apps as icons and its pages as cards (History's and the published, `AppsThing`s whose
  /// shape is a page).
  struct Island: Equatable, Identifiable {
    enum Kind: Equatable {
      case favorites
      case recent
      /// A project, by its key, with its ink (the head's folder wears it).
      case project(key: String, ink: Int64?)
      case noProject
      /// The shelf's own field's answer: no head.
      case matched
    }

    let kind: Kind
    let title: String
    let apps: [ArtifactViewRow]
    let pages: [AppsThing]

    var id: String {
      switch kind {
      case .favorites: "favorites"
      case .recent: "recent"
      case .project(let key, _): "project:\(key)"
      case .noProject: "no-project"
      case .matched: "matched"
      }
    }

    /// The place its icons and cards stand in, for the zoom (`AppsZoomSource`).
    var place: AppsPlace {
      switch kind {
      case .favorites: .kept
      case .recent: .recent
      case .project(let key, _): .project(key)
      case .noProject: .noProject
      case .matched: .matched
      }
    }

    /// The words at the head's right: "3 apps · 2 pages". Recent says what it holds instead (AP-D8 (a)).
    var count: String {
      if kind == .recent { return AppsShelf.recentCount }
      return [
        apps.isEmpty ? nil : AppsShelf.counted(apps.count, "app"),
        pages.isEmpty ? nil : AppsShelf.counted(pages.count, "page"),
      ].compactMap { $0 }.joined(separator: " · ")
    }

    /// Whether its apps run past two rows, so the head carries the expand (Apps and Pages v0.6).
    var folds: Bool { apps.count > AppsShelf.foldedApps }

    /// The apps it shows: two rows at most while folded, every one once opened.
    func shown(open: Bool) -> [ArtifactViewRow] {
      open ? apps : Array(apps.prefix(AppsShelf.foldedApps))
    }

    var isEmpty: Bool { apps.isEmpty && pages.isEmpty }

    /// A project's island and the last one wear wide cards; Favorites, Recent and the field's answer small ones.
    var wideCards: Bool {
      switch kind {
      case .project, .noProject: true
      case .favorites, .recent, .matched: false
      }
    }
  }

  /// An island's apps while it is folded: two rows of four (Apps and Pages v0.6: "two rows at most, 8 phone").
  static let foldedApps = 2 * AppsShelfChrome.across
  /// Recent's row of apps: one row (AP-D8 (a)'s drawing).
  static let recentApps = AppsShelfChrome.across
  /// Recent's row of pages.
  static let recentPages = 6
  /// The words at Recent's head (the page's "Opened lately").
  static let recentCount = "Opened lately"
  /// The heads' words.
  static let favoritesHead = "Favorites"
  static let recentHead = "Recent"

  /// The favorite apps, then a row of the favorite pages (AP-D6 (a)); nil when nothing is a favorite.
  let favorites: Island?
  /// What this account opened last, newest first, favorites left out (AP-D8 (a)); nil when nothing was opened.
  let recent: Island?
  /// Each project, its newest page first.
  let projects: [Island]
  /// The apps and the pages with no project, or a project this phone has no name for: the last island.
  let noProject: Island?
  /// §9's foot.
  let foot: String
  /// "‹desktop› is still reading its history", one per desktop, never an empty shelf.
  let readingLines: [String]
  let clipped: Bool
  /// The ids (`AppsThing.id`) of things whose desktop is away: listed and greyed, never dropped (DS-L8).
  let away: Set<String>
  /// Every thing the shelf holds, once each: the apps newest first, then the pages (either kind) newest first.
  let things: [AppsThing]

  /// Every island, in the shelf's order.
  var islands: [Island] { [favorites, recent].compactMap { $0 } + projects + [noProject].compactMap { $0 } }

  var isEmpty: Bool { things.isEmpty }

  /// - Parameters:
  ///   - projects: project names by key, from `project.list`.
  ///   - opened: the `openKey`s this account opened last, newest first (`AppsRecentSource`).
  ///   - here: the word for the answering desktop when the roster names none.
  init(reading: Reading, projects: [String: String], opened: [String], here: String) {
    var seen = Set<String>()
    let found = reading.pages.filter { seen.insert($0.appKey).inserted }.map(AppsThing.page)
    let rows = AppsFeed.newestFirst(reading.apps).map(AppsThing.of)
    let apps = rows.compactMap(\.app)
    // every page, History's and the published, newest first together; History's first on a tie
    let pages = Self.newestFirst(found + rows.filter { $0.shape == .page })
    let sources = reading.sources
    things = apps.map(AppsThing.app) + pages

    func island(_ kind: Island.Kind, _ title: String, apps: [ArtifactViewRow], pages: [AppsThing]) -> Island? {
      let made = Island(kind: kind, title: title, apps: apps, pages: pages)
      return made.isEmpty ? nil : made
    }

    // Each project's apps and pages, by the project their row names (a History page's `projectKey`, a published
    // thing's `published.projectKey`), only for a project this phone has a name for. The islands stand newest first by
    // the newest thing of either kind on each.
    var pagesOf: [String: [AppsThing]] = [:]
    var appsOf: [String: [ArtifactViewRow]] = [:]
    var newestOf: [String: Int64] = [:]
    var loosePages: [AppsThing] = []
    var looseApps: [ArtifactViewRow] = []
    for page in pages {
      guard let key = page.projectKey, projects[key] != nil else {
        loosePages.append(page)
        continue
      }
      pagesOf[key, default: []].append(page)
      newestOf[key] = max(newestOf[key] ?? .min, page.at)
    }
    for app in apps {
      guard let key = app.published?.projectKey, projects[key] != nil else {
        looseApps.append(app)
        continue
      }
      appsOf[key, default: []].append(app)
      newestOf[key] = max(newestOf[key] ?? .min, app.publishedAt)
    }
    let projectOrder = newestOf.keys.sorted { first, second in
      let (a, b) = (newestOf[first] ?? 0, newestOf[second] ?? 0)
      return a != b ? a > b : first < second
    }

    favorites = island(.favorites, Self.favoritesHead, apps: apps.filter(\.kept), pages: pages.filter(\.kept))
    recent = Self.recent(things: things, opened: opened)
    self.projects = projectOrder.compactMap { key in
      let cards = pagesOf[key] ?? []
      let made = appsOf[key] ?? []
      // the island's ink is its project's: a page's first, else a published app's (the home joined both)
      let ink = cards.compactMap(\.ink).first ?? made.compactMap { $0.published?.ink }.first
      return island(.project(key: key, ink: ink), projects[key] ?? "", apps: made, pages: cards)
    }
    noProject = island(.noProject, Self.noProjectHead, apps: looseApps, pages: loosePages)
    foot = Self.foot(apps: apps, pages: pages, sources: sources, here: here)
    readingLines = sources.filter { $0.libraryReady == false || MadeAppFacts.selfUnread($0) }.map {
      "\(MadeAppFacts.desktop($0, here: here)) is still reading its history"
    }
    clipped = reading.clipped
    away = Set(things.filter { Self.away($0, sources: sources) }.map(\.id))
  }

  /// Whether a thing's desktop is away (DS-L8): listed and greyed, never dropped. A History page by its desktop's
  /// standing, a row of the apps' door by its origin; a URL page never, since the site does not need its desktop.
  static func away(_ thing: AppsThing, sources: [IndexAppsSource]) -> Bool {
    if thing.isURLPage { return false }
    switch thing {
    case .page(let page): return MadeAppFacts.away(MadeAppFacts.source(of: page, in: sources))
    case .app(let row), .published(let row): return away(row)
    }
  }

  /// An app whose desktop does not answer: greyed and listed, as a page of an asleep desktop is (DS-L8).
  static func away(_ app: ArtifactViewRow) -> Bool {
    !app.originOnline || app.availability == .offline
  }

  /// The last island's head. Ruled 2026-11-12: kept. Item 273.
  static let noProjectHead = "No project"
  /// What the shelf says when the walk stopped at the phone's bound.
  /// Ruled 2026-11-12: kept. Item 273.
  static let clippedLine = "Not every app is shown here"

  /// What a shelf with no apps says. Off is the home's own words (§9). The waiting line and the empty one:
  /// Ruled 2026-11-12: kept. Item 273.
  /// A library still reading says so per desktop (`readingLines`).
  static func emptyLine(phase: AppsFeed.Phase, here: String) -> String? {
    switch phase {
    case .off: "This phone isn't connected to its home desktop"
    case .unavailable: "Can't reach \(here)"
    case .waiting: "Reading your apps"
    case .live: "Your agents haven't made an app yet"
    case .reading: nil
    }
  }

  /// The shelf's own field: titles that hold the words. Blank words list nothing, and the shelf stands as it was.
  static func matching(_ words: String, in things: [AppsThing]) -> [AppsThing] {
    let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else { return [] }
    return things.filter { $0.title.localizedCaseInsensitiveContains(words) }
  }

  /// The field's answer as an island with no head: the apps that match, then the pages of either kind.
  static func matched(_ things: [AppsThing]) -> Island {
    Island(kind: .matched, title: "", apps: things.compactMap(\.app), pages: things.filter { $0.shape == .page })
  }

  /// Search's strip and the pull's pour (MA-D7, §8): four icons, an app opened on this phone heading them and the
  /// newest after. *(The shelf's Recent was this until A3, AP-D8 (a).)* AP-3 (2026-12-04): still the pages' alone,
  /// each drawn as its preview's crop; the strip taking apps and pages in their own shapes is owed.
  static func strip(_ apps: [IndexAppRow], opened: [String]) -> [IndexAppRow] {
    var seen = Set<String>()
    let newest = newestFirst(apps.filter { seen.insert($0.appKey).inserted })
    var byFold: [String: IndexAppRow] = [:]
    for app in newest where byFold[app.foldKey] == nil { byFold[app.foldKey] = app }
    var shown = Set<String>()
    let headed = opened.compactMap { byFold[$0] }.filter { shown.insert($0.appKey).inserted }
    let rest = newest.filter { shown.insert($0.appKey).inserted }
    return Array((headed + rest).prefix(AppsShelfChrome.across))
  }

  /// Newest first, the door's own order breaking a tie.
  private static func newestFirst(_ apps: [IndexAppRow]) -> [IndexAppRow] {
    apps.enumerated().sorted { first, second in
      let (a, b) = (MadeAppFacts.at(first.element), MadeAppFacts.at(second.element))
      return a != b ? a > b : first.offset < second.offset
    }.map(\.element)
  }

  /// Things newest first by their day (`AppsThing.at`), the order handed in breaking a tie.
  private static func newestFirst(_ things: [AppsThing]) -> [AppsThing] {
    things.enumerated().sorted { first, second in
      let (a, b) = (first.element.at, second.element.at)
      return a != b ? a > b : first.offset < second.offset
    }.map(\.element)
  }

  /// AP-D8 (a): what was opened last, newest first, favorites left out, apps and pages alike. Nothing
  /// opened is no Recent: a thing an agent just made waits on its project's island, which rises to the top as the
  /// newest.
  private static func recent(things: [AppsThing], opened: [String]) -> Island? {
    var byKey: [String: AppsThing] = [:]
    for thing in things where byKey[thing.openKey] == nil { byKey[thing.openKey] = thing }
    var shown = Set<String>()
    let rows = opened.compactMap { byKey[$0] }.filter { !$0.kept && shown.insert($0.id).inserted }
    let apps = Array(rows.compactMap(\.app).prefix(recentApps))
    let pages = Array(rows.filter { $0.shape == .page }.prefix(recentPages))
    let island = Island(kind: .recent, title: recentHead, apps: apps, pages: pages)
    return island.isEmpty ? nil : island
  }

  /// §9: "142 apps on 2 desktops · mini is asleep — 23 of its apps wait for it". The counts are the rows this phone
  /// holds: a source's `rows` counts its desktop's rows before the fold, so a sum would count a shared page twice.
  /// A3: pages are counted as pages ("3 apps and 12 pages on 2 desktops"); a shelf of one shape names that one alone.
  /// AP-3: the desktops are every one a page's source or an app's origin names. AP-7d: a published page is a page, on
  /// its origin; a URL page waits for no desktop.
  private static func foot(
    apps: [ArtifactViewRow], pages: [AppsThing], sources: [IndexAppsSource], here: String
  ) -> String {
    let desktops = Set(sources.map(\.device)).union(apps.map(\.originDeviceId))
      .union(pages.compactMap { $0.published?.originDeviceId })
    var parts = ["\(things(apps: apps.count, pages: pages.count)) on \(counted(desktops.count, "desktop"))"]
    for source in sources where source.state == .asleep {
      let waitingPages = pages.filter { !$0.isURLPage && Self.device(of: $0) == source.device }.count
      let waitingApps = apps.filter { $0.originDeviceId == source.device }.count
      guard waitingPages + waitingApps > 0 else { continue }
      let desktop = MadeAppFacts.desktop(source, here: here)
      let verb = waitingPages + waitingApps == 1 ? "waits" : "wait"
      let of = things(apps: waitingApps, pages: waitingPages, of: true)
      parts.append("\(desktop) is asleep — \(of) \(verb) for it")
    }
    return parts.joined(separator: " · ")
  }

  /// The desktop a page is on: a History page's serving desktop, a published one's origin.
  private static func device(of page: AppsThing) -> String? {
    switch page {
    case .page(let row): row.device
    case .app(let row), .published(let row): row.originDeviceId
    }
  }

  /// "3 apps and 12 pages", "12 pages", or "0 apps" for none; with `of`, "23 of its apps" and "2 of its apps and pages".
  private static func things(apps: Int, pages: Int, of: Bool = false) -> String {
    if of {
      let noun = apps > 0 && pages > 0 ? "apps and pages" : pages > 0 ? "pages" : "apps"
      return "\(apps + pages) of its \(noun)"
    }
    if apps > 0, pages > 0 { return "\(counted(apps, "app")) and \(counted(pages, "page"))" }
    if pages > 0 { return counted(pages, "page") }
    return counted(apps, "app")
  }

  static func counted(_ count: Int, _ noun: String) -> String {
    count == 1 ? "1 \(noun)" : "\(count) \(noun)s"
  }
}
