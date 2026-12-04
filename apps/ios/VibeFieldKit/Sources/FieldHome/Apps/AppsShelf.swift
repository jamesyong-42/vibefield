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

struct AppsShelf: Equatable {
  /// What the door answered, every page walked.
  struct Reading: Equatable {
    let apps: [IndexAppRow]
    let sources: [IndexAppsSource]
    let clipped: Bool
  }

  /// One island: a head, its apps as icons and its pages as cards.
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
    let apps: [IndexAppRow]
    let pages: [IndexAppRow]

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
    func shown(open: Bool) -> [IndexAppRow] {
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
  /// Each project, its newest row first.
  let projects: [Island]
  /// Apps and pages with no project, or a project this phone has no name for: the last island.
  let noProject: Island?
  /// §9's foot.
  let foot: String
  /// "‹desktop› is still reading its history", one per desktop, never an empty shelf.
  let readingLines: [String]
  let clipped: Bool
  /// The `appKey`s of apps whose desktop is away: listed and greyed, never dropped (DS-L8).
  let away: Set<String>
  /// The newest rows, once each: what the shelf holds.
  let rows: [IndexAppRow]

  /// Every island, in the shelf's order.
  var islands: [Island] { [favorites, recent].compactMap { $0 } + projects + [noProject].compactMap { $0 } }

  /// - Parameters:
  ///   - projects: project names by key, from `project.list`.
  ///   - opened: fold keys this account opened last, newest first (`AppsRecentSource`).
  ///   - here: the word for the answering desktop when the roster names none.
  ///   - shapes: which rows are apps (`AppsShapes`).
  init(
    reading: Reading, projects: [String: String], opened: [String], here: String, shapes: AppsShapes = .madeAppsArePages
  ) {
    var seen = Set<String>()
    let newest = Self.newestFirst(reading.apps.filter { seen.insert($0.appKey).inserted })
    let sources = reading.sources
    let shape = shapes.of
    rows = newest

    func island(_ kind: Island.Kind, _ title: String, _ rows: [IndexAppRow]) -> Island? {
      let made = Island(
        kind: kind, title: title, apps: rows.filter { shape($0) == .app }, pages: rows.filter { shape($0) == .page })
      return made.isEmpty ? nil : made
    }

    var byProject: [String: [IndexAppRow]] = [:]
    var projectOrder: [String] = []
    var loose: [IndexAppRow] = []
    for row in newest {
      guard let key = row.projectKey, projects[key] != nil else {
        loose.append(row)
        continue
      }
      if byProject[key] == nil { projectOrder.append(key) }
      byProject[key, default: []].append(row)
    }

    let kept = newest.filter(\.kept)
    favorites = island(.favorites, Self.favoritesHead, kept)
    recent = Self.recent(newest: newest, opened: opened, shape: shape)
    self.projects = projectOrder.compactMap { key in
      let rows = byProject[key] ?? []
      return island(.project(key: key, ink: rows.compactMap(\.ink).first), projects[key] ?? "", rows)
    }
    noProject = island(.noProject, Self.noProjectHead, loose)
    foot = Self.foot(rows: newest, sources: sources, here: here, shape: shape)
    readingLines = sources.filter { $0.libraryReady == false || MadeAppFacts.selfUnread($0) }.map {
      "\(MadeAppFacts.desktop($0, here: here)) is still reading its history"
    }
    clipped = reading.clipped
    away = Set(newest.filter { MadeAppFacts.away(MadeAppFacts.source(of: $0, in: sources)) }.map(\.appKey))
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
  static func matching(_ words: String, in apps: [IndexAppRow]) -> [IndexAppRow] {
    let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else { return [] }
    return apps.filter { $0.title.localizedCaseInsensitiveContains(words) }
  }

  /// The field's answer as an island with no head: the apps that match, then the pages.
  static func matched(_ rows: [IndexAppRow], shapes: AppsShapes = .madeAppsArePages) -> Island {
    Island(
      kind: .matched, title: "", apps: rows.filter { shapes.of($0) == .app },
      pages: rows.filter { shapes.of($0) == .page })
  }

  /// Search's strip and the pull's pour (MA-D7, §8): four icons, an app opened on this phone heading them and the
  /// newest after. *(The shelf's Recent was this until A3, AP-D8 (a).)*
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

  /// AP-D8 (a): what was opened last, newest first, favorites left out. Nothing opened is no Recent: a thing an agent
  /// just made waits on its project's island, which rises to the top as the newest.
  private static func recent(
    newest: [IndexAppRow], opened: [String], shape: (IndexAppRow) -> AppsShape
  ) -> Island? {
    var byFold: [String: IndexAppRow] = [:]
    for row in newest where byFold[row.foldKey] == nil { byFold[row.foldKey] = row }
    var shown = Set<String>()
    let rows = opened.compactMap { byFold[$0] }.filter { !$0.kept && shown.insert($0.appKey).inserted }
    let apps = Array(rows.filter { shape($0) == .app }.prefix(recentApps))
    let pages = Array(rows.filter { shape($0) == .page }.prefix(recentPages))
    let island = Island(kind: .recent, title: recentHead, apps: apps, pages: pages)
    return island.isEmpty ? nil : island
  }

  /// §9: "142 apps on 2 desktops · mini is asleep — 23 of its apps wait for it". The counts are the fold's rows this
  /// phone holds: a source's `rows` counts its desktop's rows before the fold, so a sum would count a shared app twice.
  /// A3: pages are counted as pages ("3 apps and 12 pages on 2 desktops"); a shelf of one shape names that one alone.
  private static func foot(
    rows: [IndexAppRow], sources: [IndexAppsSource], here: String, shape: (IndexAppRow) -> AppsShape
  ) -> String {
    var parts = ["\(things(rows, shape: shape, fallback: "app")) on \(counted(sources.count, "desktop"))"]
    for source in sources where source.state == .asleep {
      let waiting = rows.filter { $0.device == source.device }
      guard !waiting.isEmpty else { continue }
      let desktop = MadeAppFacts.desktop(source, here: here)
      let verb = waiting.count == 1 ? "waits" : "wait"
      parts.append("\(desktop) is asleep — \(things(waiting, shape: shape, fallback: "app", of: true)) \(verb) for it")
    }
    return parts.joined(separator: " · ")
  }

  /// "3 apps and 12 pages", "12 pages", or "0 apps" for none; with `of`, "23 of its apps" and "2 of its apps and pages".
  private static func things(
    _ rows: [IndexAppRow], shape: (IndexAppRow) -> AppsShape, fallback: String, of: Bool = false
  ) -> String {
    let apps = rows.filter { shape($0) == .app }.count
    let pages = rows.count - apps
    if of {
      let noun = apps > 0 && pages > 0 ? "apps and pages" : pages > 0 ? "pages" : "apps"
      return "\(rows.count) of its \(noun)"
    }
    if apps > 0, pages > 0 { return "\(counted(apps, "app")) and \(counted(pages, "page"))" }
    if pages > 0 { return counted(pages, "page") }
    return counted(apps, fallback)
  }

  static func counted(_ count: Int, _ noun: String) -> String {
    count == 1 ? "1 \(noun)" : "\(count) \(noun)s"
  }
}
