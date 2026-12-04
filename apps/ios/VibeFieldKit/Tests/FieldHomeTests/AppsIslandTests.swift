import FieldAgents
import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// A3 (2026-12-03; AP-D2 (a), AP-D4 (a), AP-D8 (a), AP-D9 (a)) — what the islands read beyond the shelf's grouping: an
/// app's dealt picture and where it is fetched from, Recent's record, the public mark, a page's maker, the words under a
/// card, and where a row of cards fades. How any of it looks is for a device: nothing here was seen on a screen.
/// AP-3 (2026-12-04): the picture is an app's (an `artifact.*` row's), and Recent and the globe read either.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("A3 — the islands' facts: the dealt picture, Recent's record, the globe, the seal, the card's words, the fade")
struct AppsIslandTests {
  /// `AppsWire.row` with fields of its own.
  private static func row(_ name: String, extra: [String: JSONValue] = [:]) throws -> IndexAppRow {
    guard case .object(var fields) = AppsWire.row(name) else { throw CancellationError() }
    for (key, value) in extra { fields[key] = value }
    return try IndexAppRow(json: .object(fields))
  }

  // MARK: - The dealt picture (A2's `icon`), an app's alone
  // AP-7d (2026-12-04): a page row carries no icon, so the two rows that read one off a page went (a page is never
  // dealt); the reader's own row for it is FieldProductTests' `noPageIcon`.

  @Test("an app's icon this build cannot read costs the icon, never the row: a word that cannot stand in a path is none")
  func iconUnreadable() throws {
    let bad: JSONValue = .object(["pattern": .string("../x"), "palette": .string("prism")])
    let app = try ArtifactViewRow(json: AppsLive.row("trip", icon: bad))
    #expect(app.icon == nil)
    #expect(app.title == "trip")
    let read = try #require(
      DealtIcon(
        json: .object([
          "pattern": .string("mobius"), "palette": .string("saturn-blue"), "glyph": .string("plane"),
          "servedBy": .string("desk"),
        ])))
    #expect(read.pattern == "mobius" && read.palette == "saturn-blue")
    #expect(read.glyph == "plane" && read.servedBy == "desk")
    let noGlyph = DealtIcon(
      json: .object(["pattern": .string("night"), "palette": .string("prism"), "glyph": .string("Bad")]))
    #expect(noGlyph?.glyph == nil, "a glyph that is not a word is dropped")
  }

  @Test("AP-3: an app's picture stands under its own listener, <url>/.vibefield/preview/icons/v1/<face>/<px>.png")
  func pictureAddress() throws {
    let icon: JSONValue = .object([
      "pattern": .string("print"), "palette": .string("prism"), "servedBy": .string("desk"),
    ])
    let app = try ArtifactViewRow(json: AppsLive.row("trip", icon: icon))
    let picture = try #require(AppsDealtPicture.of(app, pixels: 180))
    #expect(picture.url == "https://desk.tail1234.ts.net:17180/.vibefield/preview/icons/v1/print.prism/256.png")
    let key = picture.key
    let hex = key.allSatisfy { $0.isHexDigit }
    #expect(key.count == 64 && hex)
    let glyphed = try ArtifactViewRow(
      json: AppsLive.row(
        "trip", url: "https://desk.tail1234.ts.net:17180/",
        icon: .object([
          "pattern": .string("print"), "palette": .string("prism"), "glyph": .string("plane"),
          "servedBy": .string("desk"),
        ])))
    let small = try #require(AppsDealtPicture.of(glyphed, pixels: 60))
    #expect(small.url == "https://desk.tail1234.ts.net:17180/.vibefield/preview/icons/v1/print.prism.plane/64.png")
  }

  @Test("no picture until it is served: not dealt, not drawn, drawn by another device, or no bound URL")
  func noPictureYet() throws {
    let plain = try ArtifactViewRow(json: AppsLive.row("a"))
    #expect(AppsDealtPicture.of(plain, pixels: 180) == nil)
    let undrawn = try ArtifactViewRow(
      json: AppsLive.row("b", icon: .object(["pattern": .string("night"), "palette": .string("prism")])))
    #expect(AppsDealtPicture.of(undrawn, pixels: 180) == nil)
    let elsewhere = try ArtifactViewRow(
      json: AppsLive.row(
        "c", icon: .object(["pattern": .string("night"), "palette": .string("prism"), "servedBy": .string("mini")])))
    #expect(AppsDealtPicture.of(elsewhere, pixels: 180) == nil)
    let unbound = try ArtifactViewRow(
      json: AppsLive.row(
        "d", url: nil,
        icon: .object(["pattern": .string("night"), "palette": .string("prism"), "servedBy": .string("desk")])))
    #expect(AppsDealtPicture.of(unbound, pixels: 180) == nil)
    // AP-7d: a row its publish declared a page is read with no icon, so it has no picture, whatever comes
    let declared = try ArtifactViewRow(
      json: AppsLive.row(
        "e", icon: .object(["pattern": .string("night"), "palette": .string("prism"), "servedBy": .string("desk")]),
        published: AppsLive.pagePublished("e")))
    #expect(AppsDealtPicture.of(declared, pixels: 180) == nil)
  }

  @Test("the served square is the smallest of 64, 128, 256 and 512 that holds the pixels, else 512")
  func servedSize() {
    #expect(DealtIcon.size(for: 60) == 64)
    #expect(DealtIcon.size(for: 64) == 64)
    #expect(DealtIcon.size(for: 90) == 128)
    #expect(DealtIcon.size(for: 180) == 256)
    #expect(DealtIcon.size(for: 2000) == 512)
  }

  // MARK: - Recent's record (the home's `openedAt`)

  @Test("Recent reads the home's record, pages' and apps' alike, newest first; else this phone's own ledger")
  func recentRecord() throws {
    let things: [AppsThing] = [
      .page(try Self.row("a", extra: ["openedAt": .int(300)])),
      .page(try Self.row("b")),
      .app(try ArtifactViewRow(json: AppsLive.row("live", openedAt: 600))),
      .page(try Self.row("c", extra: ["openedAt": .int(900)])),
    ]
    let recorded = AppsRecentSource.opened(phone: ["app:b"], things: things)
    #expect(recorded == ["app:c", "app:live", "app:a"])
    let older: [AppsThing] = [.page(try Self.row("a")), .app(try ArtifactViewRow(json: AppsLive.row("live")))]
    let phone = AppsRecentSource.opened(phone: ["app:live", "app:b"], things: older)
    #expect(phone == ["app:live", "app:b"])
  }

  // MARK: - The globe (PB-2's `public`)

  @Test("a thing the home marks public wears the globe, app or page; every other, and an older home's, does not")
  func publicMark() throws {
    let shared = AppsThing.page(try Self.row("a", extra: ["public": .bool(true)]))
    let plain = AppsThing.page(try Self.row("b"))
    let sharedApp = AppsThing.app(try ArtifactViewRow(json: AppsLive.row("c", isPublic: true)))
    #expect(AppsReach.doorSays(shared))
    #expect(AppsReach.doorSays(sharedApp))
    #expect(AppsReach.doorSays(plain) == false)
    #expect(AppsReach.none(shared) == false)
    let fixture = AppsReach.fixture(["app:c"])
    #expect(fixture(sharedApp) && !fixture(shared))
  }

  // MARK: - The seal (AP-D4 (a))

  @Test("a page's maker is its agent through the catalog, by its mark and label; with no agent it is a file")
  func maker() throws {
    let catalog = AgentCatalog(entries: [])
    let agent = try Self.row("a", extra: ["provider": .string("some-agent")])
    let made = AppsMaker.of(agent, catalog: catalog)
    #expect(made == .agent(mark: "some-agent", label: "some-agent"))
    #expect(made.spoken == "Made by some-agent")
    let file = try Self.row("b")
    #expect(AppsMaker.of(file, catalog: catalog) == .file)
    #expect(AppsMaker.file.spoken == "A file")
  }

  // MARK: - The card's words

  @Test("under a card: its day on a project's island, its project in Favorites and Recent")
  func cardWords() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try #require(TimeZone(identifier: "UTC"))
    let locale = Locale(identifier: "en_US")
    let now = Date(timeIntervalSince1970: 1_796_299_200)  // 2026-12-03 12:00 UTC
    let today = try Self.row("t", extra: ["publishedAt": .int(1_796_290_200_000), "projectKey": .string("p")])
    let yesterday = try Self.row("y", extra: ["publishedAt": .int(1_796_212_800_000)])
    let older = try Self.row("o", extra: ["publishedAt": .int(1_795_867_200_000)])
    let lastYear = try Self.row("l", extra: ["publishedAt": .int(1_760_011_200_000)])
    let projects = ["p": "Kyoto trip"]
    let onProject = AppsCardWords.meta(
      today, on: .project(key: "p", ink: nil), projects: projects, now: now, calendar: calendar, locale: locale)
    #expect(onProject == "Today")
    let inFavorites = AppsCardWords.meta(
      today, on: .favorites, projects: projects, now: now, calendar: calendar, locale: locale)
    #expect(inFavorites == "Kyoto trip")
    let noProject = AppsCardWords.meta(
      yesterday, on: .recent, projects: projects, now: now, calendar: calendar, locale: locale)
    #expect(noProject == "Yesterday")
    let day = AppsCardWords.day(older, now: now, calendar: calendar, locale: locale)
    #expect(day == "Nov 28")
    let year = AppsCardWords.day(lastYear, now: now, calendar: calendar, locale: locale)
    #expect(year.contains("2025"))
  }

  // MARK: - The fade

  @Test("a row fades at its right while more is to swipe, and at its left once it has been swiped")
  func fade() {
    let atStart = AppsRowFade(offset: 0, overflow: 300)
    #expect(atStart.left == false && atStart.right)
    let midway = AppsRowFade(offset: 120, overflow: 300)
    #expect(midway.left && midway.right)
    let atEnd = AppsRowFade(offset: 300, overflow: 300)
    #expect(atEnd.left && atEnd.right == false)
    let fits = AppsRowFade(offset: 0, overflow: -40)
    #expect(fits.left == false && fits.right == false)
  }

  @Test("the fade's stops: clear over the page's 4 at each fading end, opaque from 48 in at the left and to 64 in")
  func fadeStops() {
    let both = AppsRowFadeMask.stops(AppsRowFade(offset: 10, overflow: 300), width: 400)
    let locations = both.map { Double($0.location) }
    let expected = [0.01, 0.12, 0.84, 0.99]
    let close = locations.count == expected.count && zip(locations, expected).allSatisfy { abs($0 - $1) < 1e-9 }
    #expect(close, "\(locations)")
    let none = AppsRowFadeMask.stops(AppsRowFade(), width: 400)
    let plain = none.map { Double($0.location) }
    #expect(plain == [0, 1])
  }
}
