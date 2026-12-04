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
}
