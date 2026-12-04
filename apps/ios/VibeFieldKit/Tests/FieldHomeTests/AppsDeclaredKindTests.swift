import FieldAgents
import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// AP-7d (2026-12-04; an app and a page are two kinds, declared at their publish) — the phone reads which things are
/// cards and which are icons by the declared kind, never by the door: every History row is a page, a row of the apps'
/// door is what its publish declared it. A published page is a card with History's, named as a page by its row's
/// `published.pageId`, opened in the frame from its row's address; a URL page (a `link` row, or a History row whose
/// `pageSource` is `url`) opens its link in Safari and is never greyed for its desktop. DESIGN.md §8 "The phone's
/// Apps", AP-7d's amendment. How any of it looks is for a device: nothing here was seen on a screen.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@MainActor
@Suite("AP-7d — cards and icons by the declared kind: a published page, a URL page")
struct AppsDeclaredKindTests {
  private static let projects = ["p-a": "Alpha"]

  private static func page(
    _ name: String, at: Int64 = 100, device: String = "desk", extra: [String: JSONValue] = [:]
  ) throws -> IndexAppRow {
    guard case .object(var fields) = AppsWire.row(name, at: at, device: device) else { throw CancellationError() }
    for (key, value) in extra { fields[key] = value }
    return try IndexAppRow(json: .object(fields))
  }

  private static func published(
    _ id: String, at: Int64 = 100, origin: String = "desk", online: Bool = true, availability: String = "active",
    kept: Bool = false, openedAt: Int64? = nil, by: String = "agent", projectKey: String? = nil, ink: Int64? = nil
  ) throws -> ArtifactViewRow {
    try ArtifactViewRow(
      json: AppsLive.row(
        id, at: at, origin: origin, kept: kept, online: online, openedAt: openedAt, availability: availability,
        published: AppsLive.pagePublished(id, by: by, projectKey: projectKey, ink: ink)))
  }

  private static func shelf(
    _ pages: [IndexAppRow], apps: [ArtifactViewRow], sources: [IndexAppsSource] = [], opened: [String] = []
  ) -> AppsShelf {
    AppsShelf(
      reading: .init(pages: pages, apps: apps, sources: sources, clipped: false), projects: projects, opened: opened,
      here: "studio")
  }

  // MARK: - The declared kind

  @Test("a row of the apps' door is what its publish declared it: a page is a card, named by its page id")
  func declaredKind() throws {
    let app = AppsThing.of(try ArtifactViewRow(json: AppsLive.row("a1")))
    #expect(app.shape == .app && app.app != nil && app.published == nil)
    let row = try Self.published("pub")
    let page = AppsThing.of(row)
    let pageId = AppsLive.pageId("pub")
    #expect(page.shape == .page && page.published == row && page.app == nil && page.page == nil)
    #expect(page.target == .page(appId: pageId))
    #expect(page.id == "page:\(pageId)" && page.openKey == page.id && page.storeKey == page.id)
    #expect(page.link == nil && !page.isURLPage)
    let facts: JSONValue = .object([
      "version": .int(1), "versions": .int(1), "by": .string("agent"), "kind": .string("app"),
    ])
    let declaredApp = try ArtifactViewRow(json: AppsLive.row("a2", published: facts))
    #expect(AppsThing.of(declaredApp).shape == .app)
  }

  @Test("a published page whose id this build cannot read is still a card: it has no target, and its own id")
  func noPageId() throws {
    let row = try ArtifactViewRow(json: AppsLive.row("pub", published: AppsLive.pagePublished("pub", pageId: "x")))
    let page = AppsThing.of(row)
    #expect(page.shape == .page && page.target == nil)
    #expect(page.id == "published:desk:pub" && page.storeKey == page.id && page.openKey == page.id)
    #expect(AppsShareTarget.of(page, sources: []) == nil, "nothing can share it")
  }

  @Test("a URL page: a `link` row, or a History row whose source is a URL; its link is what Safari opens")
  func urlPages() throws {
    let linkRow = AppsThing.of(try ArtifactViewRow(json: AppsLive.link("l1", link: "https://example.com/a")))
    #expect(linkRow.shape == .page && linkRow.isURLPage && linkRow.link == "https://example.com/a")
    let hosted = "https://claude.ai/code/artifact/review"
    let found = AppsThing.page(
      try Self.page("h1", extra: ["pageSource": .string("url"), "hostedUrl": .string(hosted)]))
    #expect(found.isURLPage && found.link == hosted)
    let unreadable = AppsThing.page(try Self.page("h2", extra: ["pageSource": .string("url")]))
    #expect(unreadable.isURLPage && unreadable.link == nil, "no link to open: it opens nowhere")
    let file = AppsThing.page(
      try Self.page("h3", extra: ["pageSource": .string("file"), "hostedUrl": .string(hosted)]))
    #expect(!file.isURLPage && file.link == nil, "a page with its own bytes opens in the frame")
    let older = AppsThing.page(try Self.page("h4", extra: ["hostedUrl": .string(hosted)]))
    #expect(!older.isURLPage, "a home from before the field says no source: today's page")
  }

  // MARK: - The shelf

  @Test("a published page stands among the cards, newest first with History's, never among the icons")
  func amongTheCards() throws {
    let shelf = Self.shelf(
      [try Self.page("older", at: 100), try Self.page("newest", at: 900)],
      apps: [try ArtifactViewRow(json: AppsLive.row("app", at: 500)), try Self.published("pub", at: 500)])
    let last = try #require(shelf.noProject)
    let apps = last.apps.map(\.title)
    #expect(apps == ["app"])
    let pages = last.pages.map(\.title)
    #expect(pages == ["newest", "pub", "older"])
    #expect(last.count == "1 app · 3 pages")
    #expect(shelf.foot == "1 app and 3 pages on 1 desktop")
    let things = shelf.things.map(\.title)
    #expect(things == ["app", "newest", "pub", "older"])
  }

  @Test("a published page stands on its project's island, a favorite in Favorites' cards, an opened one in Recent's")
  func islandsFavoritesRecent() throws {
    let pub = try Self.published("pub", at: 300, kept: true, projectKey: "p-a", ink: 4)
    let opened = try Self.published("seen", at: 200, openedAt: 50)
    let shelf = Self.shelf([], apps: [pub, opened], opened: ["page:\(AppsLive.pageId("seen"))"])
    let alpha = try #require(shelf.projects.first)
    #expect(alpha.kind == .project(key: "p-a", ink: 4))
    let alphaPages = alpha.pages.map(\.title)
    #expect(alphaPages == ["pub"] && alpha.apps.isEmpty)
    let favorites = try #require(shelf.favorites)
    let favoritePages = favorites.pages.map(\.title)
    #expect(favoritePages == ["pub"] && favorites.apps.isEmpty)
    let recent = try #require(shelf.recent)
    let recentPages = recent.pages.map(\.title)
    #expect(recentPages == ["seen"] && recent.apps.isEmpty)
    let found = AppsShelf.matched(AppsShelf.matching("pub", in: shelf.things))
    let foundPages = found.pages.map(\.title)
    #expect(foundPages == ["pub"] && found.apps.isEmpty)
  }

  @Test("a URL page is never greyed while its desktop sleeps, and never waits for it; a published page is")
  func awayAndWaiting() throws {
    let sources = [try IndexAppsSource(json: AppsWire.source("mini", name: "mini", state: "asleep"))]
    let link = try ArtifactViewRow(json: AppsLive.link("l1", origin: "mini", online: false))
    let served = try Self.published("pub", origin: "mini", online: false)
    let hosted = try Self.page(
      "h1", device: "mini",
      extra: ["pageSource": .string("url"), "hostedUrl": .string("https://claude.ai/code/artifact/h1")])
    let kept = try Self.page("h2", device: "mini")
    let shelf = Self.shelf([hosted, kept], apps: [link, served], sources: sources)
    #expect(!shelf.away.contains(AppsThing.of(link).id))
    #expect(!shelf.away.contains(hosted.appKey))
    #expect(shelf.away.contains(AppsThing.of(served).id))
    #expect(shelf.away.contains(kept.appKey))
    #expect(shelf.foot == "4 pages on 1 desktop · mini is asleep — 2 of its pages wait for it")
  }

  // MARK: - The star, the open record, Recent, Share

  @Test("a published page's star and its open record name its page target; one with no target sends nothing")
  func markAndRecord() async throws {
    let home = AppsLiveTests.Home()
    let feed = AppsFeed()
    feed.attach(home, home: "desk")
    let pub = AppsThing.of(try Self.published("pub"))
    let took = await feed.mark(pub, kept: true)
    #expect(took == nil)
    await feed.opened(pub)
    let hosted = AppsThing.page(
      try Self.page("h1", extra: ["pageSource": .string("url"), "hostedUrl": .string("https://example.com/h1")]))
    await feed.opened(hosted)
    let marks = home.marks()
    #expect(marks.count == 3)
    let star = try #require(marks.first ?? nil)
    #expect(star["target"]?["kind"]?.stringValue == "page")
    #expect(star["target"]?["appId"]?.stringValue == AppsLive.pageId("pub"))
    #expect(star["kept"]?.boolValue == true && star["foldKey"] == nil)
    let record = try #require(marks[1])
    #expect(record["target"]?["appId"]?.stringValue == AppsLive.pageId("pub"))
    #expect(record["opened"]?.boolValue == true)
    let safari = try #require(marks[2])
    #expect(safari["target"]?["kind"]?.stringValue == "page" && safari["target"]?["appId"]?.stringValue == "h1")
    #expect(safari["opened"]?.boolValue == true)
    let lost = AppsThing.of(
      try ArtifactViewRow(json: AppsLive.row("x", published: AppsLive.pagePublished("x", pageId: "bad"))))
    let words = await feed.mark(lost, kept: true)
    #expect(words == "Couldn't add x to Favorites.")
    await feed.opened(lost)
    #expect(home.marks().count == 3, "nothing names it to its desktop")
  }

  @Test("Recent reads a published page's record under its page target's key")
  func recentRecord() throws {
    var reading = AppsFeed.Reading()
    reading.live = [
      try Self.published("pub", openedAt: 700), try ArtifactViewRow(json: AppsLive.row("a", openedAt: 600)),
    ]
    let opened = AppsRecentSource.opened(phone: [], reading: reading)
    #expect(opened == ["page:\(AppsLive.pageId("pub"))", "app:a"])
  }

  @Test("a published page is shared as an app is, on its origin, by its page target")
  func share() throws {
    let page = AppsThing.of(try Self.published("pub", origin: "mini"))
    let target = try #require(AppsShareTarget.of(page, sources: []))
    let params = target.params
    #expect(params["target"]?["kind"]?.stringValue == "page")
    #expect(params["target"]?["appId"]?.stringValue == AppsLive.pageId("pub"))
    #expect(params["device"]?.stringValue == "mini")
  }

  // MARK: - The frame

  @Test("a published page opens in the frame from its row's address, under its page key; its words say page")
  func opensInTheFrame() throws {
    let model = AppOpenModel()
    model.opensApps = true
    let page = AppsThing.of(try Self.published("pub"))
    let served = model.open(row: page)
    #expect(served)
    guard case .serving(let key, let url, _) = model.phase else {
      Issue.record("not serving: \(model.phase)")
      return
    }
    #expect(key == page.id && url.absoluteString == AppsLive.url)
    let removing = AppsThing.of(try Self.published("gone", availability: "removing"))
    #expect(!model.open(row: removing))
    guard case .refused(let refusedKey, let honest) = model.phase else {
      Issue.record("not refused: \(model.phase)")
      return
    }
    #expect(refusedKey == removing.id && honest.title == "This page is being removed")
    let shut = AppOpenModel()
    shut.opensApps = false
    #expect(!shut.open(row: page))
  }

  @Test("a published page's own honest screen says page; a URL page with no readable link says it can't open")
  func honestScreens() throws {
    let away = AppsHonest.of(published: try Self.published("pub", availability: "source-unavailable"))
    #expect(away.title == "desk can't serve this page right now" && away.act == nil)
    let link = try ArtifactViewRow(json: AppsLive.link("l1", link: "javascript:alert(1)"))
    #expect(link.link == nil)
    #expect(AppsHonest.of(published: link).title == AppsHonest.unreadableLink)
  }

  @Test("About a History URL page says no preview line: it never has one")
  func aboutAURLPage() throws {
    let hosted = try Self.page(
      "h1", extra: ["pageSource": .string("url"), "hostedUrl": .string("https://example.com/h1")])
    let about = AppsAbout.of(hosted, agent: nil, sources: [], projects: [:], here: "studio")
    #expect(about.noPreview == nil)
    let kept = try Self.page("h2", extra: ["openable": .bool(true)])
    let keptAbout = AppsAbout.of(kept, agent: nil, sources: [], projects: [:], here: "studio")
    #expect(keptAbout.noPreview != nil, "a page with no preview yet still says why")
  }

  // MARK: - The card

  @Test("a published page's seal: an agent the row does not name, or a file the person published")
  func seal() throws {
    let byAgent = AppsMaker.of(AppsThing.of(try Self.published("a")), catalog: .empty)
    #expect(byAgent == .someAgent && byAgent.spoken == "Made by an agent")
    let byPerson = AppsMaker.of(AppsThing.of(try Self.published("b", by: "person")), catalog: .empty)
    #expect(byPerson == .file && byPerson.spoken == "A file")
  }

  @Test("PB-8b: a published page that names its maker wears the seal a History page of that maker wears, by one rule")
  func sealByMaker() throws {
    let catalog = AgentCatalog(entries: [])
    let named = try ArtifactViewRow(
      json: AppsLive.row("m", published: AppsLive.pagePublished("m", provider: "some-agent")))
    let published = AppsMaker.of(AppsThing.of(named), catalog: catalog)
    #expect(published == .agent(mark: "some-agent", label: "some-agent"))
    #expect(published.spoken == "Made by some-agent")
    let history = try Self.page("h", extra: ["provider": .string("some-agent")])
    let found = AppsMaker.of(AppsThing.page(history), catalog: catalog)
    #expect(found == published, "the same maker reads the same seal from either row")
    let link = try ArtifactViewRow(json: AppsLive.link("l"))
    let unnamed = AppsMaker.of(AppsThing.of(link), catalog: catalog)
    #expect(unnamed == .someAgent, "a row naming none keeps the file's mark")
  }

  @Test("a published page's card words: its project in Favorites, its day on its island")
  func cardWords() throws {
    let page = AppsThing.of(try Self.published("pub", at: 1_764_806_400_000, projectKey: "p-a"))
    let now = Date(timeIntervalSince1970: 1_764_806_400)
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try #require(TimeZone(identifier: "UTC"))
    let inFavorites = AppsCardWords.meta(page, on: .favorites, projects: Self.projects, now: now, calendar: calendar)
    #expect(inFavorites == "Alpha")
    let onIsland = AppsCardWords.meta(
      page, on: .project(key: "p-a", ink: nil), projects: Self.projects, now: now, calendar: calendar)
    #expect(onIsland == "Today")
  }

  @Test("a published page's preview is the still under its own bound address; a URL page has none")
  func servedPreview() throws {
    var fields = try #require(AppsLive.row("pub", published: AppsLive.pagePublished("pub")).objectValue)
    fields["thumbnailUrl"] = .string("\(AppsLive.url)/.vibefield/preview/thumbnail.jpg?v=3")
    let row = try ArtifactViewRow(json: .object(fields))
    let still = try #require(AppsServedPreview.of(row))
    #expect(still.url == "\(AppsLive.url)/.vibefield/preview/thumbnail.jpg?v=3")
    let key = still.key
    let hex = key.allSatisfy { $0.isHexDigit }
    #expect(key.count == 64 && hex)
    fields["thumbnailUrl"] = .string("https://elsewhere.tail1234.ts.net:17180/.vibefield/preview/thumbnail.jpg?v=3")
    let elsewhere = try ArtifactViewRow(json: .object(fields))
    #expect(AppsServedPreview.of(elsewhere) == nil, "a still elsewhere is none")
    let link = try ArtifactViewRow(json: AppsLive.link("l1"))
    #expect(AppsServedPreview.of(link) == nil)
  }

  @Test("no page wears a dealt icon: a published page's row is read with none, so the frame draws the fallback")
  func noPageIcon() throws {
    let icon: JSONValue = .object([
      "pattern": .string("print"), "palette": .string("prism"), "servedBy": .string("desk"),
    ])
    let row = try ArtifactViewRow(json: AppsLive.row("pub", icon: icon, published: AppsLive.pagePublished("pub")))
    #expect(row.icon == nil)
    #expect(AppsDealtPicture.of(row, pixels: 180) == nil)
    let app = try ArtifactViewRow(json: AppsLive.row("app", icon: icon))
    #expect(AppsDealtPicture.of(app, pixels: 180) != nil, "an app still wears its own")
  }
}
