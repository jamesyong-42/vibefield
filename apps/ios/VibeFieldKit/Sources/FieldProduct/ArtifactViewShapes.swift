import Foundation

// AP-3 (2026-12-04) — the phone reads apps: `ArtifactView`, the row of `artifact.list` and `artifact.subscribe`
// (contracts `artifacts.ts`), mirrored at last. That door's comment names live apps on the phone a follow-up; this is
// it. An APP is a row of these doors (a live server, a served folder, and from PB-1 a published app), by `artifactId`;
// a PAGE is a row of `index.apps.*` (`IndexAppRow`), by `appId`. The shape is the door's, never a guess.
// Read tolerantly: a row this build cannot read costs that row, never the list, and a field it does not know is kept
// as unknown. The fields the shelf slice and the icons slice join onto the row (`kept`, `openedAt`, `icon`) and PB-2's
// `public` are read when present; a home from before them answers none, and the phone says nothing it was not told.

/// `ArtifactAvailability`: the origin's claim fused with its liveness, as the home binds it. A word not heard is
/// `unknown`, drawn as not open.
public enum ArtifactAvailability: String, Sendable, Equatable, CaseIterable {
  case active
  case starting
  case removing
  case sourceUnavailable = "source-unavailable"
  case error
  case offline
  case unknown

  public init(wire: String?) {
    self = wire.flatMap(Self.init(rawValue:)) ?? .unknown
  }
}

/// `ArtifactView` — one app as the home answers it. `url` and `thumbnailUrl` are present only once the home bound them
/// to the origin's own name, so a URL here is the home's word, never the origin's claim.
public struct ArtifactViewRow: Sendable, Equatable, Identifiable {
  public let artifactId: String
  /// `<originDeviceId>:<artifactId>`: the row's key across desktops. Opaque.
  public let artifactKey: String
  public let title: String
  /// `proxy` (a live server) or `folder` (a served folder). An open grammar: a word not heard is kept as it came.
  public let kind: String
  public let originDeviceId: String
  public let originDeviceName: String
  public let originOnline: Bool
  /// The app's root, once bound. Read only as a root claim (`ArtifactRootURL.isClaim`); anything else is no URL.
  public let url: String?
  public let thumbnailUrl: String?
  public let previewRevision: Int64?
  public let openable: Bool
  public let availability: ArtifactAvailability
  public let editable: Bool
  public let error: String?
  public let publishedAt: Int64
  public let updatedAt: Int64
  /// Its dealt icon (`ArtifactCatalogEntry.icon`, A2): dealt by its origin when it first saw it.
  public let icon: DealtIcon?
  /// A favorite: the star is Keep renamed (AW-D7 (a)), joined at the home's door.
  public let kept: Bool
  /// When the person last opened it on any device, epoch ms, the home's clock.
  public let openedAt: Int64?
  /// Shared right now through the public door (PB-2's `public: true`, AP-D9 (a)).
  public let isPublic: Bool
  public let unknownFields: [String]

  public var id: String { artifactKey }

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "ArtifactView", value: json)
    artifactId = try object.requiredString("artifactId")
    title = try object.requiredString("title")
    kind = try object.requiredString("kind")
    originDeviceId = try object.requiredString("originDeviceId")
    artifactKey = object.string("artifactKey") ?? "\(originDeviceId):\(artifactId)"
    originDeviceName = object.string("originDeviceName") ?? ""
    originOnline = object.bool("originOnline") == true
    url = object.string("url").flatMap { ArtifactRootURL.isClaim($0) ? $0 : nil }
    thumbnailUrl = object.string("thumbnailUrl")
    previewRevision = object.int("previewRevision")
    openable = object.bool("openable") == true
    availability = ArtifactAvailability(wire: object.string("availability"))
    editable = object.bool("editable") == true
    error = object.string("error")
    publishedAt = object.int("publishedAt") ?? 0
    updatedAt = object.int("updatedAt") ?? publishedAt
    icon = DealtIcon(json: object.value("icon"))
    kept = object.bool("kept") == true
    openedAt = object.int("openedAt").flatMap { $0 >= 0 ? $0 : nil }
    isPublic = object.bool("public") == true
    for known in ["originBootId", "advertisedAvailability", "availabilityAt", "name", "published"] {
      _ = object.value(known)
    }
    unknownFields = object.unknownFields
  }

  /// `artifactDealtIconUrl`: `<url>/.vibefield/preview/icons/v1/<face>/<px>.png`, the picture its origin drew, served
  /// under the app's own listener beside its thumbnail. Nil while it is not dealt, not drawn yet, drawn by another
  /// device than its origin, or the home has bound no URL: then the icon is the fallback.
  public func dealtIconURL(px: Int) -> String? {
    guard let icon, icon.servedBy == originDeviceId, let url, let path = icon.path(px: px) else { return nil }
    let root = url.hasSuffix("/") ? String(url.dropLast()) : url
    return "\(root)\(Self.previewRoute)/\(path)"
  }

  /// `ARTIFACT_PREVIEW_ROUTE`: where an app's listener serves its preview folder.
  public static let previewRoute = "/.vibefield/preview"
}

/// A whole list of apps: `artifact.list`'s `{artifacts}`, or the bare list each frame of `artifact.subscribe` is.
public struct ArtifactViewList: Sendable, Equatable {
  public let rows: [ArtifactViewRow]
  /// Rows this build could not read, by reason: one bad row is not a bad list.
  public let droppedRows: [String]

  public init(json: JSONValue) throws {
    var dropped: [String] = []
    if let list = json.arrayValue {
      var read: [ArtifactViewRow] = []
      for element in list {
        do {
          read.append(try ArtifactViewRow(json: element))
        } catch {
          dropped.append(String(describing: error))
        }
      }
      rows = read
    } else {
      var object = try WireObject(shape: "ArtifactListResult", value: json)
      rows = try object.rows("artifacts", ArtifactViewRow.init(json:), dropped: &dropped)
    }
    droppedRows = dropped
  }
}
