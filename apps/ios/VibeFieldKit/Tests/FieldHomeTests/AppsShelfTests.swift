import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// MA-6a — the phone's shelf (DESIGN.md §8 "The phone's Apps"), from what the door answered. The door has folded
/// already, so nothing here folds. A3 (2026-12-03; AP-D5 (a), AP-D6 (a), AP-D8 (a)): Favorites, Recent, each project
/// and the things with no project, each on its own island, apps as icons and pages as cards.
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

  /// The shelf with every row an app (`apps` nil), or with the rows named apps and every other a page.
  private static func shelf(
    _ rows: [IndexAppRow], sources: [IndexAppsSource]? = nil, opened: [String] = [], apps: Set<String>? = nil
  ) throws -> AppsShelf {
    AppsShelf(
      reading: .init(apps: rows, sources: try sources ?? [source()], clipped: false),
      projects: projects, opened: opened, here: "This desktop",
      shapes: apps.map { AppsShapes.apps($0) } ?? .everyRowAnApp)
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
    let titles = recent.apps.map(\.title)
    #expect(titles == ["c", "a"])
    #expect(recent.title == "Recent")
    #expect(recent.count == "Opened lately")
  }

  @Test("A3 (AP-D8 (a)): Recent leaves the favorites out, and holds a row of four apps and a row of six pages")
  func recentLeavesFavoritesOut() throws {
    var rows: [IndexAppRow] = []
    for index in 0..<12 {
      rows.append(try Self.row("r\(index)", at: Int64(1000 - index), kept: index == 0))
    }
    let opened = rows.map(\.foldKey)
    let apps: Set<String> = ["desk:r0", "desk:r1", "desk:r2", "desk:r3", "desk:r4", "desk:r5"]
    let shelf = try Self.shelf(rows, opened: opened, apps: apps)
    let recent = try #require(shelf.recent)
    let recentApps = recent.apps.map(\.title)
    #expect(recentApps == ["r1", "r2", "r3", "r4"], "r0 is a favorite; one row of four")
    let recentPages = recent.pages.map(\.title)
    #expect(recentPages == ["r6", "r7", "r8", "r9", "r10", "r11"])
  }

  @Test("A3 (AP-D6 (a)): Favorites holds the favorite apps, then a row of the favorite pages; none is no island")
  func favoritesHoldTheFavorites() throws {
    let some = try Self.shelf(
      [
        try Self.row("plain", at: 900),
        try Self.row("kept-app", at: 800, kept: true),
        try Self.row("kept-page", at: 700, kept: true),
      ], apps: ["desk:plain", "desk:kept-app"])
    let favorites = try #require(some.favorites)
    let apps = favorites.apps.map(\.title)
    let pages = favorites.pages.map(\.title)
    #expect(apps == ["kept-app"])
    #expect(pages == ["kept-page"])
    #expect(favorites.title == "Favorites")
    #expect(favorites.count == "1 app · 1 page")
    let none = try Self.shelf([try Self.row("plain", at: 900)])
    #expect(none.favorites == nil)
  }

  @Test("A3 (AP-D5 (a)): each project on its own island, the newest first, its apps and its pages newest first")
  func projectIslands() throws {
    let shelf = try Self.shelf(
      [
        try Self.row("a-old", at: 100, projectKey: "p-a", ink: 1),
        try Self.row("b-new", at: 900, projectKey: "p-b", ink: 2),
        try Self.row("a-new", at: 500, projectKey: "p-a", ink: 1),
        try Self.row("a-page", at: 300, projectKey: "p-a", ink: 1),
      ], apps: ["desk:a-old", "desk:b-new", "desk:a-new"])
    let ids = shelf.projects.map(\.id)
    #expect(ids == ["project:p-b", "project:p-a"])
    let alpha = try #require(shelf.projects.last)
    #expect(alpha.title == "Alpha")
    #expect(alpha.kind == .project(key: "p-a", ink: 1))
    let apps = alpha.apps.map(\.title)
    let pages = alpha.pages.map(\.title)
    #expect(apps == ["a-new", "a-old"])
    #expect(pages == ["a-page"])
    #expect(alpha.count == "2 apps · 1 page")
    let order = shelf.islands.map(\.id)
    #expect(order == ["project:p-b", "project:p-a"])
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
    var rows: [IndexAppRow] = []
    for index in 0..<10 {
      rows.append(try Self.row("f\(index)", at: Int64(1000 - index), projectKey: "p-a"))
    }
    let whole = try Self.shelf(rows)
    let island = try #require(whole.projects.first)
    #expect(island.folds)
    let folded = island.shown(open: false).count
    let open = island.shown(open: true).count
    #expect(folded == 8)
    #expect(open == 10)
    let eight = try Self.shelf(Array(rows.prefix(8)))
    let short = try #require(eight.projects.first)
    #expect(short.folds == false)
  }

  @Test("an app with no project, or a project with no name here, stands on the last island")
  func noProject() throws {
    let shelf = try Self.shelf([
      try Self.row("loose", at: 900),
      try Self.row("nameless", at: 800, projectKey: "p-unlisted"),
      try Self.row("filed", at: 700, projectKey: "p-a"),
    ])
    let loose = try #require(shelf.noProject)
    let titles = loose.apps.map(\.title)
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
    let titles = loose.apps.map(\.title)
    #expect(titles == ["twice", "x", "y"])
  }

  @Test("search's strip and the pull keep their four: an app opened on this phone heads them, the newest after")
  func stripKeepsItsFour() throws {
    let rows = [
      try Self.row("a", at: 900),
      try Self.row("b", at: 800),
      try Self.row("c", at: 700),
      try Self.row("d", at: 600),
      try Self.row("e", at: 500),
    ]
    let titles = AppsShelf.strip(rows, opened: ["app:e", "app:gone", "app:c"]).map(\.title)
    #expect(titles == ["e", "c", "a", "b"])
  }

  @Test("an asleep desktop's apps stay on the shelf, marked away")
  func asleepStays() throws {
    let shelf = try Self.shelf(
      [
        try Self.row("awake", at: 900),
        try Self.row("sleeping", at: 800, device: "mini"),
      ],
      sources: [
        try Self.source(),
        try Self.source("mini", name: "mini", state: "asleep", isSelf: false),
      ])
    let loose = try #require(shelf.noProject)
    let titles = loose.apps.map(\.title)
    #expect(titles == ["awake", "sleeping"])
    #expect(shelf.away == ["mini:sleeping"])
  }

  @Test("A3: until the door names an app, every row is a page; a page wears a card on its island")
  func everyRowAPageUntilTheDoorSays() throws {
    let rows = [try Self.row("artifact", at: 900, projectKey: "p-a")]
    let shelf = AppsShelf(
      reading: .init(apps: rows, sources: [try Self.source()], clipped: false), projects: Self.projects,
      opened: [], here: "This desktop")
    let island = try #require(shelf.projects.first)
    #expect(island.apps.isEmpty)
    let pages = island.pages.map(\.title)
    #expect(pages == ["artifact"])
    #expect(island.count == "1 page")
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

  @Test("the foot counts the fold's apps, and the sources' desktops and who is asleep")
  func foot() throws {
    let two = try Self.shelf(
      [
        try Self.row("a", at: 900),
        try Self.row("b", at: 800, device: "mini"),
        try Self.row("c", at: 700, device: "mini"),
      ],
      sources: [
        try Self.source(rows: 9),
        try Self.source("mini", name: "mini", state: "asleep", rows: 9, isSelf: false),
      ])
    #expect(two.foot == "3 apps on 2 desktops · mini is asleep — 2 of its apps wait for it")
    let one = try Self.shelf(
      [try Self.row("b", at: 800, device: "mini")],
      sources: [try Self.source("mini", name: "mini", state: "asleep", isSelf: false)])
    #expect(one.foot == "1 app on 1 desktop · mini is asleep — 1 of its apps waits for it")
    // A3: pages are counted as pages
    let mixed = try Self.shelf(
      [
        try Self.row("a", at: 900),
        try Self.row("b", at: 800, device: "mini"),
        try Self.row("c", at: 700, device: "mini"),
      ],
      sources: [
        try Self.source(rows: 9),
        try Self.source("mini", name: "mini", state: "asleep", rows: 9, isSelf: false),
      ], apps: ["desk:a", "mini:b"])
    #expect(mixed.foot == "2 apps and 1 page on 2 desktops · mini is asleep — 2 of its apps and pages wait for it")
    let pages = try Self.shelf([try Self.row("p", at: 900)], apps: [])
    #expect(pages.foot == "1 page on 1 desktop")
  }
}
