import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// MA-6a — the phone's shelf (DESIGN.md §8 "The phone's Apps"), from what the door answered. The door has folded
/// already, so nothing here folds. A3 (2026-12-03; AP-D5 (a), AP-D6 (a), AP-D8 (a)): Favorites, Recent, each project
/// and the things with no project, each on its own island, apps as icons and pages as cards. AP-3 (2026-12-04): an app is a row of the `artifact.*` doors and a page a row of `index.apps.*`, each read from its own door.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("MA-6a, A3 — the shelf: Favorites, Recent, each project's island, the foot")
struct AppsShelfTests {
  private static let projects = ["p-a": "Alpha", "p-b": "Beta"]

  private static func row(
    _ name: String, at: Int64, device: String = "desk", projectKey: String? = nil, ink: Int64? = nil,
    kept: Bool = false, foldKey: String? = nil
  ) throws -> IndexAppRow {
    var fields: [String: JSONValue] = [
      "appKey": .string("\(device):\(name)"),
      "foldKey": .string(foldKey ?? "app:\(name)"),
      "device": .string(device),
      "appId": .string(name),
      "devices": .array([.string(device)]),
      "presentationId": .string("p-\(name)"),
      "title": .string(name),
      "filename": .string("\(name).html"),
      "sessionId": .string("s-\(name)"),
      "timelineId": .string("t-\(name)"),
      "versions": .int(1),
      "publishedAt": .int(at),
      "availability": .string("captured"),
      "openable": .bool(true),
    ]
    if let projectKey { fields["projectKey"] = .string(projectKey) }
    if let ink { fields["ink"] = .int(ink) }
    if kept { fields["kept"] = .bool(true) }
    return try IndexAppRow(json: .object(fields))
  }

  private static func source(
    _ device: String = "desk", name: String = "studio", state: String = "live", rows: Int64 = 0, isSelf: Bool = true,
    libraryReady: Bool? = true
  ) throws -> IndexAppsSource {
    var fields: [String: JSONValue] = [
      "device": .string(device),
      "name": .string(name),
      "self": .bool(isSelf),
      "state": .string(state),
      "rows": .int(rows),
    ]
    if let libraryReady { fields["libraryReady"] = .bool(libraryReady) }
    return try IndexAppsSource(json: .object(fields))
  }

  /// The shelf over pages (every index row is a page) and apps (the `artifact.*` rows).
  private static func shelf(
    _ pages: [IndexAppRow], apps: [ArtifactViewRow] = [], sources: [IndexAppsSource]? = nil, opened: [String] = []
  ) throws -> AppsShelf {
    AppsShelf(
      reading: .init(pages: pages, apps: apps, sources: try sources ?? [source()], clipped: false),
      projects: projects, opened: opened, here: "This desktop")
  }

  private static func app(
    _ name: String, at: Int64, origin: String = "desk", kept: Bool = false, online: Bool = true,
    projectKey: String? = nil, ink: Int64? = nil
  ) throws -> ArtifactViewRow {
    var published: JSONValue?
    if projectKey != nil || ink != nil {
      var facts: [String: JSONValue] = ["version": .int(1), "versions": .int(1), "by": .string("agent")]
      if let projectKey { facts["projectKey"] = .string(projectKey) }
      if let ink { facts["ink"] = .int(ink) }
      published = .object(facts)
    }
    return try ArtifactViewRow(
      json: AppsLive.row(name, at: at, origin: origin, kept: kept, online: online, published: published))
  }

  @Test("A3: Recent holds what was opened, newest first, and nothing more; nothing opened is no Recent")
  func recentIsWhatWasOpened() throws {
    let rows = [
      try Self.row("a", at: 900),
      try Self.row("b", at: 800),
      try Self.row("c", at: 700),
    ]
    let none = try Self.shelf(rows)
    #expect(none.recent == nil)
    let shelf = try Self.shelf(rows, opened: ["app:c", "app:gone", "app:a"])
    let recent = try #require(shelf.recent)
    let titles = recent.pages.map(\.title)
    #expect(titles == ["c", "a"])
    #expect(recent.apps.isEmpty)
    #expect(recent.title == "Recent")
    #expect(recent.count == "Opened lately")
  }

  @Test("AP-3 (AP-D8 (a)): Recent holds apps and pages alike, favorites left out, a row of four and a row of six")
  func recentLeavesFavoritesOut() throws {
    var pages: [IndexAppRow] = []
    for index in 0..<8 {
      pages.append(try Self.row("p\(index)", at: Int64(1000 - index), kept: index == 0))
    }
    var apps: [ArtifactViewRow] = []
    for index in 0..<6 {
      apps.append(try Self.app("a\(index)", at: Int64(2000 - index), kept: index == 0))
    }
    // every open, the apps' and the pages' interleaved, newest first
    var opened: [String] = []
    for index in 0..<8 {
      if index < 6 { opened.append("app:a\(index)") }
      opened.append(pages[index].foldKey)
    }
    let shelf = try Self.shelf(pages, apps: apps, opened: opened)
    let recent = try #require(shelf.recent)
    let recentApps = recent.apps.map(\.title)
    #expect(recentApps == ["a1", "a2", "a3", "a4"], "a0 is a favorite; one row of four")
    let recentPages = recent.pages.map(\.title)
    #expect(recentPages == ["p1", "p2", "p3", "p4", "p5", "p6"], "p0 is a favorite; one row of six")
  }

  @Test("AP-3 (AP-D6 (a)): Favorites holds the favorite apps, then a row of the favorite pages; none is no island")
  func favoritesHoldTheFavorites() throws {
    let some = try Self.shelf(
      [
        try Self.row("plain", at: 900),
        try Self.row("kept-page", at: 700, kept: true),
      ],
      apps: [try Self.app("plain-app", at: 950), try Self.app("kept-app", at: 800, kept: true)])
    let favorites = try #require(some.favorites)
    let apps = favorites.apps.map(\.title)
    let pages = favorites.pages.map(\.title)
    #expect(apps == ["kept-app"])
    #expect(pages == ["kept-page"])
    #expect(favorites.title == "Favorites")
    #expect(favorites.count == "1 app · 1 page")
    let none = try Self.shelf([try Self.row("plain", at: 900)], apps: [try Self.app("plain-app", at: 950)])
    #expect(none.favorites == nil)
  }

  @Test("A3 (AP-D5 (a)): each project on its own island, the newest first, its pages newest first")
  func projectIslands() throws {
    let shelf = try Self.shelf([
      try Self.row("a-old", at: 100, projectKey: "p-a", ink: 1),
      try Self.row("b-new", at: 900, projectKey: "p-b", ink: 2),
      try Self.row("a-new", at: 500, projectKey: "p-a", ink: 1),
    ])
    let ids = shelf.projects.map(\.id)
    #expect(ids == ["project:p-b", "project:p-a"])
    let alpha = try #require(shelf.projects.last)
    #expect(alpha.title == "Alpha")
    #expect(alpha.kind == .project(key: "p-a", ink: 1))
    let pages = alpha.pages.map(\.title)
    #expect(pages == ["a-new", "a-old"])
    #expect(alpha.apps.isEmpty)
    #expect(alpha.count == "2 pages")
    let order = shelf.islands.map(\.id)
    #expect(order == ["project:p-b", "project:p-a"])
  }

  @Test("AP-3: an app whose row names no project stands on the last island, before its pages")
  func appsStandOnTheLastIsland() throws {
    let shelf = try Self.shelf(
      [try Self.row("filed", at: 700, projectKey: "p-a"), try Self.row("loose", at: 600)],
      apps: [try Self.app("older", at: 100), try Self.app("newer", at: 900)])
    let last = try #require(shelf.noProject)
    let apps = last.apps.map(\.title)
    let pages = last.pages.map(\.title)
    #expect(apps == ["newer", "older"])
    #expect(pages == ["loose"])
    #expect(last.count == "2 apps · 1 page")
    let projectApps = shelf.projects.flatMap(\.apps)
    #expect(projectApps.isEmpty)
    let things = shelf.things.map(\.title)
    #expect(things == ["newer", "older", "filed", "loose"])
  }

  @Test("A3: the islands' order is Favorites, Recent, each project, then the things with no project")
  func islandOrder() throws {
    let shelf = try Self.shelf(
      [
        try Self.row("loose", at: 900),
        try Self.row("filed", at: 800, projectKey: "p-a"),
        try Self.row("kept", at: 700, projectKey: "p-b", kept: true),
      ], opened: ["app:filed"])
    let order = shelf.islands.map(\.id)
    #expect(order == ["favorites", "recent", "project:p-a", "project:p-b", "no-project"])
  }

  @Test("A3: an island's apps fold to two rows of four, and the expand shows them all")
  func islandFolds() throws {
    var apps: [ArtifactViewRow] = []
    for index in 0..<10 {
      apps.append(try Self.app("f\(index)", at: Int64(1000 - index)))
    }
    let whole = try Self.shelf([], apps: apps)
    let island = try #require(whole.noProject)
    #expect(island.folds)
    let folded = island.shown(open: false).count
    let open = island.shown(open: true).count
    #expect(folded == 8)
    #expect(open == 10)
    let eight = try Self.shelf([], apps: Array(apps.prefix(8)))
    let short = try #require(eight.noProject)
    #expect(short.folds == false)
  }

  @Test("a page with no project, or a project with no name here, stands on the last island")
  func noProject() throws {
    let shelf = try Self.shelf([
      try Self.row("loose", at: 900),
      try Self.row("nameless", at: 800, projectKey: "p-unlisted"),
      try Self.row("filed", at: 700, projectKey: "p-a"),
    ])
    let loose = try #require(shelf.noProject)
    let titles = loose.pages.map(\.title)
    #expect(titles == ["loose", "nameless"])
    #expect(loose.title == "No project")
    let ids = shelf.projects.map(\.id)
    #expect(ids == ["project:p-a"])
  }

  @Test("one appKey across pages counts once; two rows sharing a fold key both stand, the door's fold is not redone")
  func neverRefolds() throws {
    let repeated = try Self.row("twice", at: 900)
    let shelf = try Self.shelf([
      repeated, repeated,
      try Self.row("x", at: 800, foldKey: "shared"),
      try Self.row("y", at: 700, foldKey: "shared"),
    ])
    let loose = try #require(shelf.noProject)
    let titles = loose.pages.map(\.title)
    #expect(titles == ["twice", "x", "y"])
  }

  @Test("search's strip and the pull keep their four: what was opened heads them, the newest after (AP-8: every thing)")
  func stripKeepsItsFour() throws {
    let rows = [
      try Self.row("a", at: 900),
      try Self.row("b", at: 800),
      try Self.row("c", at: 700),
      try Self.row("d", at: 600),
      try Self.row("e", at: 500),
    ]
    let things = rows.map(AppsThing.page)
    let titles = AppsShelf.strip(things, opened: ["app:e", "app:gone", "app:c"]).map(\.title)
    #expect(titles == ["e", "c", "a", "b"])
  }

  @Test("an asleep desktop's pages and an offline origin's apps stay on the shelf, marked away")
  func asleepStays() throws {
    let shelf = try Self.shelf(
      [
        try Self.row("awake", at: 900),
        try Self.row("sleeping", at: 800, device: "mini"),
      ],
      apps: [try Self.app("here", at: 700), try Self.app("gone", at: 600, origin: "mini", online: false)],
      sources: [
        try Self.source(),
        try Self.source("mini", name: "mini", state: "asleep", isSelf: false),
      ])
    let loose = try #require(shelf.noProject)
    let titles = loose.pages.map(\.title)
    #expect(titles == ["awake", "sleeping"])
    let apps = loose.apps.map(\.title)
    #expect(apps == ["here", "gone"])
    #expect(shelf.away == ["mini:sleeping", "app:gone"])
  }

  @Test("AP-3: every index row is a page, a card on its island; an app is the door's own row")
  func everyIndexRowIsAPage() throws {
    let rows = [try Self.row("artifact", at: 900, projectKey: "p-a")]
    let shelf = AppsShelf(
      reading: .init(pages: rows, sources: [try Self.source()], clipped: false), projects: Self.projects,
      opened: [], here: "This desktop")
    let island = try #require(shelf.projects.first)
    #expect(island.apps.isEmpty)
    let pages = island.pages.map(\.title)
    #expect(pages == ["artifact"])
    #expect(island.count == "1 page")
  }

  @Test("AP-3: the field matches apps and pages by title, the apps first")
  func fieldMatchesBoth() throws {
    let shelf = try Self.shelf(
      [try Self.row("Kyoto notes", at: 900), try Self.row("Budget", at: 800)],
      apps: [try Self.app("Kyoto map", at: 700)])
    let found = AppsShelf.matched(AppsShelf.matching("kyoto", in: shelf.things))
    let apps = found.apps.map(\.title)
    let pages = found.pages.map(\.title)
    #expect(apps == ["Kyoto map"])
    #expect(pages == ["Kyoto notes"])
    let blank = AppsShelf.matching("  ", in: shelf.things)
    #expect(blank.isEmpty)
  }

  @Test("a desktop still reading is said, never an empty shelf")
  func readingIsSaid() throws {
    let shelf = try Self.shelf(
      [],
      sources: [
        try Self.source(state: "stale"),
        try Self.source("mini", name: "mini", isSelf: false, libraryReady: false),
      ])
    #expect(
      shelf.readingLines == [
        "studio is still reading its history",
        "mini is still reading its history",
      ])
  }

  @Test("the foot counts the apps and the pages, every desktop either names, and who is asleep")
  func foot() throws {
    let pages = try Self.shelf(
      [
        try Self.row("a", at: 900),
        try Self.row("b", at: 800, device: "mini"),
        try Self.row("c", at: 700, device: "mini"),
      ],
      sources: [
        try Self.source(rows: 9),
        try Self.source("mini", name: "mini", state: "asleep", rows: 9, isSelf: false),
      ])
    #expect(pages.foot == "3 pages on 2 desktops · mini is asleep — 2 of its pages wait for it")
    let one = try Self.shelf(
      [],
      apps: [try Self.app("b", at: 800, origin: "mini", online: false)],
      sources: [try Self.source("mini", name: "mini", state: "asleep", isSelf: false)])
    #expect(one.foot == "1 app on 1 desktop · mini is asleep — 1 of its apps waits for it")
    let mixed = try Self.shelf(
      [
        try Self.row("a", at: 900),
        try Self.row("c", at: 700, device: "mini"),
      ],
      apps: [try Self.app("b", at: 800, origin: "mini"), try Self.app("d", at: 600, origin: "studio-2")],
      sources: [
        try Self.source(rows: 9),
        try Self.source("mini", name: "mini", state: "asleep", rows: 9, isSelf: false),
      ])
    #expect(mixed.foot == "2 apps and 2 pages on 3 desktops · mini is asleep — 2 of its apps and pages wait for it")
    let page = try Self.shelf([try Self.row("p", at: 900)])
    #expect(page.foot == "1 page on 1 desktop")
  }

  @Test("AP-3: a published app stands on its project's island, its icon before the project's pages, in its ink")
  func appOnItsProjectsIsland() throws {
    let shelf = try Self.shelf(
      [try Self.row("a-page", at: 500, projectKey: "p-a", ink: 1), try Self.row("loose", at: 400)],
      apps: [
        try Self.app("a-app", at: 300, projectKey: "p-a", ink: 1),
        try Self.app("b-app", at: 900, projectKey: "p-b", ink: 2),
        try Self.app("live-server", at: 800),
      ])
    let order = shelf.projects.map(\.id)
    #expect(order == ["project:p-b", "project:p-a"], "the islands stand by the newest thing on each, of either kind")
    let alpha = try #require(shelf.projects.last)
    let alphaApps = alpha.apps.map(\.title)
    let alphaPages = alpha.pages.map(\.title)
    #expect(alphaApps == ["a-app"] && alphaPages == ["a-page"], "one island holds the project's app and its page")
    #expect(alpha.kind == .project(key: "p-a", ink: 1))
    #expect(alpha.count == "1 app · 1 page")
    let beta = try #require(shelf.projects.first)
    #expect(beta.kind == .project(key: "p-b", ink: 2), "an island of apps alone wears the app's project ink")
    #expect(beta.title == "Beta")
    let last = try #require(shelf.noProject)
    let lastApps = last.apps.map(\.title)
    let lastPages = last.pages.map(\.title)
    #expect(lastApps == ["live-server"] && lastPages == ["loose"], "an app with no project stays on No project")
  }

  @Test("AP-3: an app whose project this phone has no name for stands on No project, never on an island with no name")
  func appWithAnUnknownProject() throws {
    let shelf = try Self.shelf(
      [], apps: [try Self.app("stray", at: 900, projectKey: "p-unlisted", ink: 5), try Self.app("plain", at: 800)])
    #expect(shelf.projects.isEmpty)
    let last = try #require(shelf.noProject)
    let titles = last.apps.map(\.title)
    #expect(titles == ["stray", "plain"])
    let names = shelf.islands.map(\.title)
    #expect(!names.contains(""), "no island stands without its name")
  }
}
