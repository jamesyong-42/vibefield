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
}
