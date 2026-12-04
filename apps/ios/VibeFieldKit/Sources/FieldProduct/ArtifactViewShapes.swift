import Foundation

// AP-3 (2026-12-04) — the phone reads apps: `ArtifactView`, the row of `artifact.list` and `artifact.subscribe`
// (contracts `artifacts.ts`), mirrored at last. That door's comment names live apps on the phone a follow-up; this is
// it. An APP is a row of these doors (a live server, a served folder, and from PB-1 a published app), by `artifactId`;
// a PAGE is a row of `index.apps.*` (`IndexAppRow`), by `appId`. The shape is the door's, never a guess.
// Read tolerantly: a row this build cannot read costs that row, never the list, and a field it does not know is kept
// as unknown. The fields the shelf slice and the icons slice join onto the row (`kept`, `openedAt`, `icon`) and PB-2's
// `public` are read when present; a home from before them answers none, and the phone says nothing it was not told.
// AP-7d (2026-12-04; AP-D1 of Apps and Pages as decided that day: an app and a page are two kinds, declared at
// publish): a row's publish says which it is (`published.kind`), and the door no longer does. A row declared a page
// (and every `link` row, a URL page) is a page: it is read with no dealt icon, whatever comes, since a page is never
// dealt.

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
  /// `proxy` (a live server), `folder` (a served folder) or, since PB-8, `link` (a URL page VibeField serves nothing
  /// of). An open grammar: a word not heard is kept as it came.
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
  /// Its dealt icon (`ArtifactCatalogEntry.icon`, A2): dealt by its origin at its publish. An app's alone: a row
  /// declared a page reads none (AP-7d).
  public let icon: DealtIcon?
  /// PB-8 — a URL page's own https address (`link`, `MadeAppHostedUrl`'s grammar), on a `link` row alone: opened in
  /// Safari, never in the frame. A link this build cannot read is none, and the row then cannot be opened.
  public let link: String?
  /// A favorite: the star is Keep renamed (AW-D7 (a)), joined at the home's door.
  public let kept: Bool
  /// When the person last opened it on any device, epoch ms, the home's clock.
  public let openedAt: Int64?
  /// Shared right now through the public door (PB-2's `public: true`, AP-D9 (a)).
  public let isPublic: Bool
  /// A published app's facts (PB-1's `published`): the version on show, how many it keeps, and who published it.
  /// Absent on every other app, and on a home from before PB-1.
  public let published: ArtifactPublishedFacts?
  public let unknownFields: [String]

  public var id: String { artifactKey }

  /// `ArtifactView.kind` of a URL page (PB-8).
  public static let linkKind = "link"

  /// AP-7d — whether its publish declared it a page (`published.kind: "page"`), or it is a URL page (`kind: "link"`,
  /// which is a page and only that). Everything else on the apps' door is an app.
  public var declaresPage: Bool { kind == Self.linkKind || published?.kind == .page }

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
    let dealt = DealtIcon(json: object.value("icon"))
    kept = object.bool("kept") == true
    openedAt = object.int("openedAt").flatMap { $0 >= 0 ? $0 : nil }
    isPublic = object.bool("public") == true
    published = ArtifactPublishedFacts(json: object.value("published"))
    // a link on any other row is read past and never used: only a `link` row is a URL page
    let link = object.string("link").flatMap { MadeAppHostedURL.isLink($0) ? $0 : nil }
    self.link = kind == Self.linkKind ? link : nil
    icon = kind == Self.linkKind || published?.kind == .page ? nil : dealt
    for known in ["originBootId", "advertisedAvailability", "availabilityAt", "name"] {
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

/// PB-8's `PublishedKind` (2026-12-04): what a thing is, as its publish declared it. A row with none is an app
/// (everything published before the field was one), and so is a word this build has not heard (the contracts'
/// `.catch(undefined)`).
public enum PublishedKind: String, Sendable, Equatable, CaseIterable {
  case app
  case page
}

/// PB-1's `ArtifactPublishedFacts`: read whole or not at all, so a fact this build cannot read costs the fact and never
/// the row (the contracts' `.catch(undefined)`). AP-3 (2026-12-04): where it was made, five more fields each read on
/// its own the same way — absent, the wrong type or a value outside its grammar is absent, never the facts.
/// AP-7d (2026-12-04): PB-8's three, each read on its own the same way: the declared kind, a page's target id and an
/// app's icon word. PB-8b (the same day): the agent that published it, `provider`.
public struct ArtifactPublishedFacts: Sendable, Equatable {
  /// The version on show.
  public let version: Int64
  /// How many it keeps.
  public let versions: Int64
  /// Who published the one on show: an agent or the person. An open grammar, kept as it came.
  public let by: String
  /// What its publish declared it (PB-8): absent, or a word not heard, is an app.
  public let kind: PublishedKind
  /// A page's target id (PB-8's `pageId`, 64 lowercase hex): what its star, Recent and Share name,
  /// `{kind: "page", appId: pageId}`. Its desktop derives it; the phone never does. Read on a page alone.
  public let pageId: String?
  /// The icon word an app's publish named (PB-8's `iconWord`, `AppIconWord`'s grammar). The phone draws nothing from
  /// it: an app's served picture already wears its glyph. Read on an app alone.
  public let iconWord: String?
  /// PB-8b (2026-12-04) — the agent that published the version on show (`provider`, `AgentProviderId`'s grammar): the
  /// catalog's id, the same word a History page's `provider` is, so a page's seal reads either row by one rule. Absent:
  /// the person published it, an older home, or a word outside the grammar. An open grammar, never compared to a
  /// literal (R23b).
  public let provider: String?
  /// History's id of the agent session that last published it, and its root when it was delegated (`PublishedSessionId`:
  /// 1 to 256 characters). Replicated with the row.
  public let sessionId: String?
  public let rootSessionId: String?
  /// The project of that session's root (`ProjectKey`: 1 to 256, no white space), joined by the ANSWERING door, never
  /// a replicated row's word. No name rides it: the phone names an island from `project.list`, as for a page.
  public let projectKey: String?
  /// The place it was made in (`PlaceRef`), joined with the project.
  public let place: PlaceRef?
  /// The project's deal index (`ProjectSummary.ink`), the island's ink. Read only beside a `projectKey`: an ink with no
  /// project is not taken (the Mac's rule).
  public let ink: Int64?

  public init?(json: JSONValue?) {
    guard let version = json?["version"]?.intValue, version > 0,
      let versions = json?["versions"]?.intValue, versions > 0,
      let by = json?["by"]?.stringValue, !by.isEmpty
    else { return nil }
    self.version = version
    self.versions = versions
    self.by = by
    let declared = json?["kind"]?.stringValue.flatMap(PublishedKind.init(rawValue:)) ?? .app
    kind = declared
    pageId = declared == .page ? json?["pageId"]?.stringValue.flatMap { Self.isPageId($0) ? $0 : nil } : nil
    iconWord = declared == .app ? json?["iconWord"]?.stringValue.flatMap { Self.isIconWord($0) ? $0 : nil } : nil
    provider = json?["provider"]?.stringValue.flatMap { Self.isProvider($0) ? $0 : nil }
    sessionId = Self.bounded(json?["sessionId"]?.stringValue)
    rootSessionId = Self.bounded(json?["rootSessionId"]?.stringValue)
    let project = Self.bounded(json?["projectKey"]?.stringValue).flatMap { key in
      key.unicodeScalars.contains { CharacterSet.whitespacesAndNewlines.contains($0) } ? nil : key
    }
    projectKey = project
    place = json?["place"].flatMap { value in
      guard let place = try? PlaceRef(json: value), place.device.count <= Self.maxChars,
        place.placeId.count <= Self.maxChars
      else { return nil }
      return place
    }
    ink = project == nil ? nil : json?["ink"]?.intValue.flatMap { $0 >= 0 ? $0 : nil }
  }

  /// `PublishedSessionId`'s and `ProjectKey`'s bound.
  static let maxChars = 256
  /// `DEALT_ICON.WORD_CHARS`: an icon word at its longest.
  static let iconWordChars = 40

  /// `MadeAppId`'s grammar, which a page's target id wears: 64 lowercase hex.
  static func isPageId(_ text: String) -> Bool {
    text.utf8.count == 64 && text.utf8.allSatisfy { (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }
  }

  /// `AgentProviderId`'s bound.
  static let providerChars = 128

  /// `AgentProviderId`: 1 to 128 of ASCII letters, digits, `.`, `_` and `-`, led by a letter or a digit.
  static func isProvider(_ text: String) -> Bool {
    let bytes = Array(text.utf8)
    guard let first = bytes.first, bytes.count <= providerChars else { return false }
    let alnum: (UInt8) -> Bool = {
      (0x41...0x5A).contains($0) || (0x61...0x7A).contains($0) || (0x30...0x39).contains($0)
    }
    return alnum(first) && bytes.allSatisfy { alnum($0) || $0 == 0x2E || $0 == 0x5F || $0 == 0x2D }
  }

  /// `AppIconWord`: 1 to 40 of lower-case ASCII letters, digits, hyphens and inner spaces.
  static func isIconWord(_ text: String) -> Bool {
    let bytes = Array(text.utf8)
    guard let first = bytes.first, let last = bytes.last, bytes.count <= iconWordChars else { return false }
    let edge: (UInt8) -> Bool = { (0x61...0x7A).contains($0) || (0x30...0x39).contains($0) || $0 == 0x2D }
    return edge(first) && edge(last) && bytes.allSatisfy { edge($0) || $0 == 0x20 }
  }

  private static func bounded(_ text: String?) -> String? {
    guard let text, !text.isEmpty, text.count <= maxChars else { return nil }
    return text
  }
}

/// PB-1's `AppVersion`: one kept version of a published app, as `artifact.versions` answers it.
public struct AppVersionRow: Sendable, Equatable, Identifiable {
  public let version: Int64
  public let digest: String
  public let files: Int64
  public let bytes: Int64
  public let publishedAt: Int64
  /// `agent` or `person`; an open grammar, kept as it came.
  public let by: String

  public var id: Int64 { version }

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "AppVersion", value: json)
    version = try object.requiredInt("version")
    digest = try object.requiredString("digest")
    files = object.int("files") ?? 0
    bytes = object.int("bytes") ?? 0
    publishedAt = try object.requiredInt("publishedAt")
    by = try object.requiredString("by")
    guard version > 0 else { throw WireDecodeError(shape: "AppVersion", reason: "a version is numbered from 1") }
  }
}

/// PB-1's `ArtifactVersionsResult`: the version on show and every kept one, newest first. A version this build cannot
/// read is left out, never the list (as the contracts read it).
public struct ArtifactVersionsResult: Sendable, Equatable {
  public let artifactId: String
  public let current: Int64
  public let versions: [AppVersionRow]
  public let droppedRows: [String]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "ArtifactVersionsResult", value: json)
    artifactId = try object.requiredString("artifactId")
    current = try object.requiredInt("current")
    var dropped: [String] = []
    versions = try object.rows("versions", AppVersionRow.init(json:), dropped: &dropped)
    droppedRows = dropped
  }
}
