import Foundation
import Testing

@testable import FieldProduct

/// AP-3 (2026-12-04) — the phone reads `ArtifactView`, the apps' row of `artifact.list` and
/// `artifact.subscribe`, as the contracts write it (`artifact-view.valid.json`, the contracts' own bytes, held by
/// `pnpm check:ios-fixtures`), and the fields the shelf, icons and share slices join onto it.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("AP-3 — an app's row, as the phone reads it")
struct ArtifactViewShapesTests {
  @Test("the contracts' view: its identity, its origin, its bound root and its standing")
  func validView() throws {
    let json = try Fixture.json("artifact-view.valid")
    let view = try ArtifactViewRow(json: json)
    #expect(view.artifactId == "01ARZ3NDEKTSV4RRFFQ69G5FAV")
    #expect(view.artifactKey == "01J00000000000000000000001:01ARZ3NDEKTSV4RRFFQ69G5FAV")
    #expect(view.title == "Static docs")
    #expect(view.kind == "folder")
    #expect(view.originDeviceId == "01J00000000000000000000001")
    #expect(view.originOnline)
    #expect(view.url == "https://mac.tail1234.ts.net:17180")
    #expect(view.openable)
    #expect(view.availability == .active)
    #expect(view.publishedAt == 1_700_000_000_000)
    #expect(view.updatedAt == 1_700_000_000_001)
    #expect(view.previewRevision == 2)
    #expect(view.icon == nil && view.kept == false && view.openedAt == nil && view.isPublic == false)
    let unknown = view.unknownFields
    #expect(unknown.isEmpty)
  }

  @Test("the joined fields: a favorite, its last open, its dealt icon and its share, each read when present")
  func joinedFields() throws {
    let json = try Fixture.json("artifact-view.valid")
    var fields = try #require(json.objectValue)
    fields["kept"] = .bool(true)
    fields["openedAt"] = .int(1_700_000_000_500)
    fields["public"] = .bool(true)
    fields["published"] = .bool(true)
    fields["icon"] = .object([
      "pattern": .string("mobius"), "palette": .string("prism"), "servedBy": .string("01J00000000000000000000001"),
    ])
    fields["someday"] = .string("x")
    let view = try ArtifactViewRow(json: .object(fields))
    #expect(view.kept && view.isPublic)
    #expect(view.openedAt == 1_700_000_000_500)
    let icon = try #require(view.icon)
    #expect(icon.pattern == "mobius")
    let address = view.dealtIconURL(px: 256)
    #expect(address == "https://mac.tail1234.ts.net:17180/.vibefield/preview/icons/v1/mobius.prism/256.png")
    #expect(view.dealtIconURL(px: 100) == nil, "only a served square has an address")
    let unknown = view.unknownFields
    #expect(unknown == ["someday"])
  }

  @Test("a word not heard is unknown; a URL that is no root claim is none; a row with no id is no row")
  func tolerant() throws {
    let json = try Fixture.json("artifact-view.valid")
    var fields = try #require(json.objectValue)
    fields["availability"] = .string("leaping")
    fields["url"] = .string("http://mac.tail1234.ts.net:17180")
    let view = try ArtifactViewRow(json: .object(fields))
    #expect(view.availability == .unknown)
    #expect(view.url == nil)
    fields["artifactId"] = nil
    #expect(throws: WireDecodeError.self) { try ArtifactViewRow(json: .object(fields)) }
  }

  @Test("a whole list: a stream's bare frame or the list door's {artifacts}; one bad row costs that row")
  func lists() throws {
    let good = try Fixture.json("artifact-view.valid")
    let frame = try ArtifactViewList(json: .array([good, .object(["title": .string("no id")])]))
    #expect(frame.rows.count == 1)
    #expect(frame.droppedRows.count == 1)
    let answer = try ArtifactViewList(json: .object(["artifacts": .array([good])]))
    #expect(answer.rows.count == 1)
    #expect(throws: WireDecodeError.self) { try ArtifactViewList(json: .object([:])) }
  }

  @Test("a dealt icon's path: icons/v1/<pattern>.<palette>[.<glyph>]/<px>.png, served squares only")
  func iconPath() throws {
    let icon = try #require(
      DealtIcon(json: .object(["pattern": .string("night"), "palette": .string("prism"), "glyph": .string("plane")])))
    #expect(icon.path(px: 64) == "icons/v1/night.prism.plane/64.png")
    #expect(icon.path(px: 65) == nil)
  }

  // MARK: - PB-1's published app and its versions (the shapes of `artifact-view.published.json` and
  // `artifact-versions.valid.json`, written here until those contracts fixtures are under this branch)

  static let published: JSONValue = .object([
    "artifactId": .string("01ARZ3NDEKTSV4RRFFQ69G5FAV"),
    "artifactKey": .string("01J00000000000000000000001:01ARZ3NDEKTSV4RRFFQ69G5FAV"),
    "title": .string("Trip Planner"),
    "kind": .string("folder"),
    "originDeviceId": .string("01J00000000000000000000001"),
    "originDeviceName": .string("studio"),
    "originBootId": .string("fieldd-a1b2c3d4e5f60718"),
    "originOnline": .bool(true),
    "url": .string("https://studio.tail1234.ts.net:17180"),
    "openable": .bool(true),
    "advertisedAvailability": .string("active"),
    "availability": .string("active"),
    "availabilityAt": .int(1_796_340_000_002),
    "editable": .bool(true),
    "publishedAt": .int(1_796_330_000_000),
    "updatedAt": .int(1_796_340_000_001),
    "published": .object([
      "version": .int(2), "versions": .int(2), "by": .string("agent"),
      "sessionId": .string("01JF0000000000000000000SES"), "rootSessionId": .string("01JF000000000000000000ROOT"),
      "projectKey": .string("r:01JF00000000000000000PROJ"),
      "place": .object(["device": .string("01J00000000000000000000001"), "placeId": .string("pl-trips")]),
      "ink": .int(4),
    ]),
    "public": .bool(true),
  ])

  static func version(_ number: Int64, digest: String, files: Int64, bytes: Int64, at: Int64) -> JSONValue {
    .object([
      "version": .int(number), "digest": .string(digest), "files": .int(files), "bytes": .int(bytes),
      "publishedAt": .int(at), "by": .string("agent"),
    ])
  }

  @Test("PB-1: a published app's row says its version on show, how many it keeps and who published it")
  func publishedFacts() throws {
    let view = try ArtifactViewRow(json: Self.published)
    let facts = try #require(view.published)
    #expect(facts.version == 2 && facts.versions == 2 && facts.by == "agent")
    // AP-3: where it was made (the stack's `artifact-view.published.json`, value for value)
    #expect(facts.sessionId == "01JF0000000000000000000SES")
    #expect(facts.rootSessionId == "01JF000000000000000000ROOT")
    #expect(facts.projectKey == "r:01JF00000000000000000PROJ")
    #expect(facts.place == PlaceRef(device: "01J00000000000000000000001", placeId: "pl-trips"))
    #expect(facts.ink == 4)
    #expect(view.isPublic)
    let unknown = view.unknownFields
    #expect(unknown.isEmpty)
    // a fact this build cannot read costs the fact, never the row
    guard case .object(var fields) = Self.published else { return }
    fields["published"] = .object(["version": .int(0), "versions": .int(2), "by": .string("agent")])
    let unreadable = try ArtifactViewRow(json: .object(fields))
    #expect(unreadable.published == nil)
    #expect(unreadable.title == "Trip Planner")
  }

  @Test("PB-1: artifact.versions' answer, newest first; a version this build cannot read is left out")
  func versions() throws {
    let answer: JSONValue = .object([
      "artifactId": .string("01ARZ3NDEKTSV4RRFFQ69G5FAV"),
      "current": .int(2),
      "versions": .array([
        Self.version(
          2, digest: "8f3c2a7d9b1e4f6a0c5d8e2b7a9f1c3e5d7b9a1c3e5f7d9b1a3c5e7f9d1b3a5c", files: 12, bytes: 482_113,
          at: 1_796_340_000_000),
        Self.version(
          1, digest: "1b3d5f7a9c1e3a5c7e9b1d3f5a7c9e1b3d5f7a9c1e3a5c7e9b1d3f5a7c9e1b3d", files: 11, bytes: 470_021,
          at: 1_796_330_000_000),
        .object(["version": .int(0)]),
      ]),
    ])
    let read = try ArtifactVersionsResult(json: answer)
    #expect(read.artifactId == "01ARZ3NDEKTSV4RRFFQ69G5FAV")
    #expect(read.current == 2)
    let numbers = read.versions.map(\.version)
    #expect(numbers == [2, 1])
    #expect(read.droppedRows.count == 1)
    let first = try #require(read.versions.first)
    #expect(first.files == 12 && first.bytes == 482_113 && first.by == "agent")
  }

  @Test("AP-2's address vector: an app's picture under its own listener, or none (the cases of dealt-icon-url)")
  func dealtIconVector() throws {
    let origin = "01J00000000000000000000001"
    func view(_ url: String?, _ icon: JSONValue?) throws -> ArtifactViewRow {
      var fields: [String: JSONValue] = [
        "artifactId": .string("01ARZ3NDEKTSV4RRFFQ69G5FAV"), "title": .string("x"), "kind": .string("folder"),
        "originDeviceId": .string(origin),
      ]
      if let url { fields["url"] = .string(url) }
      if let icon { fields["icon"] = icon }
      return try ArtifactViewRow(json: .object(fields))
    }
    func icon(_ pattern: String, _ palette: String, glyph: String? = nil, by: String? = origin) -> JSONValue {
      var fields: [String: JSONValue] = ["pattern": .string(pattern), "palette": .string(palette)]
      if let glyph { fields["glyph"] = .string(glyph) }
      if let by { fields["servedBy"] = .string(by) }
      return .object(fields)
    }
    let cases: [(String?, JSONValue?, Int, String?)] = [
      (
        "https://mac.tail1234.ts.net:17180", icon("wormhole", "saturn-blue"), 128,
        "https://mac.tail1234.ts.net:17180/.vibefield/preview/icons/v1/wormhole.saturn-blue/128.png"
      ),
      (
        "https://mac.tail1234.ts.net:17180/", icon("contour", "champagne"), 64,
        "https://mac.tail1234.ts.net:17180/.vibefield/preview/icons/v1/contour.champagne/64.png"
      ),
      (
        "https://mini.tail1234.ts.net:19999", icon("mobius", "golden-rings", glyph: "globe"), 512,
        "https://mini.tail1234.ts.net:19999/.vibefield/preview/icons/v1/mobius.golden-rings.globe/512.png"
      ),
      ("https://mac.tail1234.ts.net:17180", icon("night", "prism", by: nil), 128, nil),
      ("https://mac.tail1234.ts.net:17180", icon("night", "prism", by: "01J00000000000000000000002"), 128, nil),
      (nil, icon("night", "prism"), 128, nil),
      ("https://mac.tail1234.ts.net:17180", nil, 128, nil),
      ("https://mac.tail1234.ts.net:17180/app/", icon("night", "prism"), 128, nil),
      ("http://mac.tail1234.ts.net:17180", icon("night", "prism"), 128, nil),
      ("https://mac.tail1234.ts.net:17180", icon("night", "prism"), 100, nil),
    ]
    for (url, face, px, expected) in cases {
      let row = try view(url, face)
      let address = row.dealtIconURL(px: px)
      #expect(address == expected, "\(url ?? "no url") \(px)")
    }
  }

  @Test("AP-3: where a published app was made is read field by field; absent, the wrong type or out of grammar is none")
  func whereItWasMade() throws {
    let base: [String: JSONValue] = ["version": .int(1), "versions": .int(1), "by": .string("person")]
    let none = try #require(ArtifactPublishedFacts(json: .object(base)))
    #expect(none.sessionId == nil && none.rootSessionId == nil && none.projectKey == nil)
    #expect(none.place == nil && none.ink == nil)
    var wrong = base
    wrong["sessionId"] = .int(7)
    wrong["rootSessionId"] = .string("")
    wrong["projectKey"] = .string("two words")
    wrong["place"] = .object(["device": .string("d")])
    wrong["ink"] = .int(3)
    let read = try #require(ArtifactPublishedFacts(json: .object(wrong)))
    #expect(read.sessionId == nil && read.rootSessionId == nil)
    #expect(read.projectKey == nil, "a key with white space is outside ProjectKey's grammar")
    #expect(read.place == nil, "a place with no placeId is none")
    #expect(read.ink == nil, "an ink with no project is not taken")
    #expect(read.version == 1, "the facts stand without them")
    var long = base
    long["sessionId"] = .string(String(repeating: "s", count: 257))
    long["projectKey"] = .string("r:p")
    long["ink"] = .int(-1)
    let bounded = try #require(ArtifactPublishedFacts(json: .object(long)))
    #expect(bounded.sessionId == nil, "past 256 characters is none")
    #expect(bounded.projectKey == "r:p")
    #expect(bounded.ink == nil, "a negative ink is none")
  }

  // MARK: - AP-7d (2026-12-04): the declared kind, a page's target id, an app's icon word, a URL page's link

  private static let pageId = String(repeating: "ab", count: 32)

  /// `artifact-view.valid` with fields of the test's own.
  private static func view(_ extra: [String: JSONValue?]) throws -> ArtifactViewRow {
    let json = try Fixture.json("artifact-view.valid")
    var fields = try #require(json.objectValue)
    for (key, value) in extra { fields[key] = value }
    return try ArtifactViewRow(json: .object(fields))
  }

  @Test("AP-7d: the contracts' kept page: a page by its publish, its target id and its project, its own address, no icon")
  func publishedPageFixture() throws {
    let row = try ArtifactViewRow(json: try Fixture.json("artifact-view.published-page"))
    #expect(row.kind == "folder" && row.declaresPage)
    #expect(row.icon == nil && row.link == nil)
    #expect(row.url == "https://studio.tail1234.ts.net:17181")
    let facts = try #require(row.published)
    #expect(facts.kind == .page && facts.iconWord == nil)
    #expect(facts.pageId == "b0af409198d58b1bc1be08eab81d26822890205f1539d9bebf2afa343d9d49a6")
    #expect(facts.projectKey == "r:01JF00000000000000000PROJ" && facts.ink == 4)
    #expect(facts.provider == "claude", "PB-8b: the agent that published it, the catalog's id")
    let unknown = row.unknownFields.filter { $0 != "//" }
    #expect(unknown.isEmpty, "a fixture's note is its only word the row does not read")
  }

  @Test("AP-7d: the contracts' URL page: a `link` row with its link and no address, open, a page")
  func linkPageFixture() throws {
    let row = try ArtifactViewRow(json: try Fixture.json("artifact-view.link-page"))
    #expect(row.kind == "link" && row.declaresPage)
    #expect(row.link == "https://example.com/posts/the-quarter")
    #expect(row.url == nil && row.thumbnailUrl == nil && row.icon == nil)
    #expect(row.openable && row.availability == .active)
    let facts = try #require(row.published)
    #expect(facts.kind == .page && facts.version == 2 && facts.versions == 1)
    #expect(facts.pageId == "2b3cb2be832d48fdb6f9a66ac4d9a9485cbf42f6a2f3c5ec0d7fc6f77120bcf6")
    #expect(facts.provider == "claude")
    let unknown = row.unknownFields.filter { $0 != "//" }
    #expect(unknown.isEmpty)
  }

  @Test("AP-7d: the contracts' published app: an app, its icon word, and the icon dealt at its publish with that glyph")
  func publishedAppFixture() throws {
    let row = try ArtifactViewRow(json: try Fixture.json("artifact-view.published-app"))
    #expect(row.kind == "folder" && !row.declaresPage)
    let facts = try #require(row.published)
    #expect(facts.kind == .app && facts.iconWord == "globe" && facts.pageId == nil)
    #expect(facts.provider == "claude", "an app's facts carry its maker too; nothing draws it")
    let icon = try #require(row.icon)
    #expect(icon.pattern == "night" && icon.palette == "saturn-blue" && icon.glyph == "globe")
    let address = row.dealtIconURL(px: 256)
    #expect(address == "https://studio.tail1234.ts.net:17180/.vibefield/preview/icons/v1/night.saturn-blue.globe/256.png")
    let unknown = row.unknownFields.filter { $0 != "//" }
    #expect(unknown.isEmpty)
  }

  @Test("AP-7d: a row its publish declared a page is a page: its target id is read, and it is read with no dealt icon")
  func declaredPage() throws {
    let icon: JSONValue = .object([
      "pattern": .string("mobius"), "palette": .string("prism"), "servedBy": .string("01J00000000000000000000001"),
    ])
    let page = try Self.view([
      "published": .object([
        "version": .int(2), "versions": .int(2), "by": .string("agent"), "kind": .string("page"),
        "pageId": .string(Self.pageId), "iconWord": .string("chart"),
      ]),
      "icon": icon,
    ])
    let facts = try #require(page.published)
    #expect(facts.kind == .page && facts.pageId == Self.pageId)
    #expect(facts.iconWord == nil, "an icon word is an app's")
    #expect(page.declaresPage)
    #expect(page.icon == nil, "a page is never dealt, whatever comes")
    #expect(page.dealtIconURL(px: 256) == nil)
    let unknown = page.unknownFields
    #expect(unknown.isEmpty)
  }

  @Test("AP-7d: an app's publish names its icon word; no kind, or a kind not heard, is an app")
  func declaredApp() throws {
    let base: [String: JSONValue] = ["version": .int(1), "versions": .int(1), "by": .string("agent")]
    let absent = try #require(ArtifactPublishedFacts(json: .object(base)))
    #expect(absent.kind == .app && absent.pageId == nil && absent.iconWord == nil)
    var named = base
    named["kind"] = .string("app")
    named["iconWord"] = .string("type text")
    named["pageId"] = .string(Self.pageId)
    let app = try #require(ArtifactPublishedFacts(json: .object(named)))
    #expect(app.kind == .app && app.iconWord == "type text")
    #expect(app.pageId == nil, "a target id is a page's")
    var later = base
    later["kind"] = .string("someday")
    let unheard = try #require(ArtifactPublishedFacts(json: .object(later)))
    #expect(unheard.kind == .app)
    let row = try Self.view(["published": .object(named)])
    #expect(!row.declaresPage)
  }

  @Test("AP-7d: a target id or an icon word outside its grammar is none, never the facts")
  func pageIdAndWordGrammar() throws {
    let base: [String: JSONValue] = ["version": .int(1), "versions": .int(1), "by": .string("agent")]
    for bad in ["short", String(repeating: "AB", count: 32), String(repeating: "g", count: 64)] {
      var fields = base
      fields["kind"] = .string("page")
      fields["pageId"] = .string(bad)
      let facts = try #require(ArtifactPublishedFacts(json: .object(fields)))
      #expect(facts.kind == .page && facts.pageId == nil, "\(bad)")
    }
    for bad in ["Bad Word", " lead", "trail ", "", String(repeating: "a", count: 41), "dot.ted"] {
      var fields = base
      fields["iconWord"] = .string(bad)
      let facts = try #require(ArtifactPublishedFacts(json: .object(fields)))
      #expect(facts.iconWord == nil, "\(bad)")
    }
    var good = base
    good["iconWord"] = .string(String(repeating: "a", count: 40))
    let longest = try #require(ArtifactPublishedFacts(json: .object(good)))
    #expect(longest.iconWord?.count == 40)
  }

  @Test("PB-8b: the maker is read in AgentProviderId's grammar; a person's facts and an unreadable word name none")
  func makerGrammar() throws {
    let base: [String: JSONValue] = ["version": .int(1), "versions": .int(1), "by": .string("agent")]
    for good in ["claude", "some-agent.v2_x", "9lives", String(repeating: "a", count: 128)] {
      var fields = base
      fields["provider"] = .string(good)
      let facts = try #require(ArtifactPublishedFacts(json: .object(fields)))
      #expect(facts.provider == good, "\(good)")
    }
    for bad: JSONValue in [
      .string(""), .string("-lead"), .string("has space"), .string("dot/slash"),
      .string(String(repeating: "a", count: 129)), .int(3),
    ] {
      var fields = base
      fields["provider"] = bad
      let facts = try #require(ArtifactPublishedFacts(json: .object(fields)))
      #expect(facts.provider == nil, "\(bad)")
      #expect(facts.version == 1, "the facts stand without it")
    }
    var person = base
    person["by"] = .string("person")
    let byPerson = try #require(ArtifactPublishedFacts(json: .object(person)))
    #expect(byPerson.provider == nil)
  }

  @Test("AP-7d: a `link` row is a URL page: its link is read, it has no URL and no icon, and it is a page")
  func linkRow() throws {
    let row = try Self.view([
      "kind": .string("link"), "link": .string("https://example.com/post?id=1"), "url": nil, "previewRevision": nil,
      "published": .object(["version": .int(1), "versions": .int(1), "by": .string("agent")]),
      "icon": .object(["pattern": .string("night"), "palette": .string("prism")]),
    ])
    #expect(row.kind == "link" && row.link == "https://example.com/post?id=1")
    #expect(row.url == nil && row.icon == nil)
    #expect(row.declaresPage, "a link row is a page, whatever its facts say")
    let unknown = row.unknownFields
    #expect(unknown.isEmpty)
  }

  @Test("AP-7d: a link outside its grammar is none; a link on a row that is not a link row is read past and never used")
  func linkGrammar() throws {
    for bad in [
      "http://example.com/", "javascript:alert(1)", "https://user:pw@example.com/", "https://", "https://a b.com/",
      "https://example.com/\u{e9}", "https://user@example.com/",
    ] {
      let row = try Self.view(["kind": .string("link"), "link": .string(bad)])
      #expect(row.link == nil, "\(bad)")
      #expect(row.declaresPage)
    }
    let folder = try Self.view(["link": .string("https://example.com/")])
    #expect(folder.link == nil && !folder.declaresPage)
    let unknown = folder.unknownFields
    #expect(unknown.isEmpty, "a link is a known word on any row")
  }
}
