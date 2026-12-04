import Foundation

// MA-6a (absorbing MA-1b, which never landed; decided 2026-11-09) — the apps doors, as the phone READS them:
// `index.apps.list`'s page (`IndexAppsResult`, `packages/contracts/src/agent-index.ts`) and an apps refusal
// (`MadeAppOpenRefusal`, artifacts.ts). Hand-written tolerant readers of the contracts' shapes, as every reader in this
// target is: the goldens under `Tests/FieldProductTests/Fixtures` are the contracts' own bytes
// (`pnpm check:ios-fixtures`), and a word this build has not heard costs that fact, never the row.
//
// The door has already folded (MA-D4: "one app as the fold answers it"), so nothing here folds. The row is narrowed to
// what the shelf draws; a known field the phone has no use for is read past so it is not named as unknown.

/// rosetta's six availability words, and `unknown` (`MADE_APP_AVAILABILITIES`, open: a word this build has not heard
/// reads as `unknown`).
public enum MadeAppAvailability: String, Sendable, Equatable, CaseIterable {
  case captured
  case notCaptured = "not_captured"
  case missing
  case tooLarge = "too_large"
  case unsupported
  case changedDuringRead = "changed_during_read"
  case unknown

  public init(wire: String?) {
    self = wire.flatMap(Self.init(rawValue:)) ?? .unknown
  }
}

/// Item 588 (2026-11-19) — why a row has no preview of its page yet, as its origin says it: the contracts'
/// `MADE_APP_PREVIEW_STATES`. Open: a word this build has not heard reads as `unknown`, which About shows as no state.
public enum MadeAppPreviewState: String, Sendable, Equatable, CaseIterable {
  case owed
  case failed
  case unknown

  public init(wire: String?) {
    self = wire.flatMap(Self.init(rawValue:)) ?? .unknown
  }
}

/// An app's face (MA-D10 (b); `MadeAppPreview`), which carries no URL: the address is derived from its desktop's
/// `previewsBase` and never stored. A preview this build cannot read costs the preview, never the row.
public struct MadeAppPreview: Sendable, Equatable {
  public let id: String
  public let digest: String

  public init?(json: JSONValue?) {
    guard let id = json?["id"]?.stringValue, let digest = json?["digest"]?.stringValue else { return nil }
    self.id = id
    self.digest = digest
  }
}

/// AH §6's rule for a root URL (`artifactRootUrlClaim`, artifacts.ts): printable ASCII with no `%` or `\`, `https://`,
/// a canonical DNS name, a port spelled canonically inside AH's range, and nothing else.
public enum ArtifactRootURL {
  /// `ARTIFACT_LIMITS.URL_CHARS`
  public static let maxChars = 2048
  /// `ARTIFACT_LIMITS.LISTEN_PORT_MIN`
  public static let portMin = 10_000
  /// `ARTIFACT_LIMITS.LISTEN_PORT_MAX`
  public static let portMax = 19_999

  public static func isClaim(_ raw: String) -> Bool {
    guard raw.utf16.count <= maxChars,
      raw.unicodeScalars.allSatisfy({ (0x21...0x7E).contains($0.value) }),
      !raw.contains("%"), !raw.contains("\\"), raw.hasPrefix("https://")
    else { return false }
    var rest = raw.dropFirst("https://".count)
    if rest.hasSuffix("/") { rest = rest.dropLast() }
    guard let colon = rest.firstIndex(of: ":") else { return false }
    let hostname = rest[..<colon]
    let portText = rest[rest.index(after: colon)...]
    guard !hostname.contains(where: { "/?#@".contains($0) }), isCanonicalDnsName(hostname) else { return false }
    guard (1...5).contains(portText.count), portText.allSatisfy({ $0.isASCII && $0.isNumber }),
      let port = Int(portText), String(port) == portText, (portMin...portMax).contains(port)
    else { return false }
    return true
  }

  /// `isCanonicalDnsName`: at most 253 characters, at least two labels, each `DNS_LABEL` of 1…63.
  private static func isCanonicalDnsName(_ host: Substring) -> Bool {
    guard !host.isEmpty, host.utf8.count <= 253, host.contains(".") else { return false }
    return host.split(separator: ".", omittingEmptySubsequences: false).allSatisfy(isDnsLabel)
  }

  private static func isDnsLabel(_ label: Substring) -> Bool {
    let bytes = Array(label.utf8)
    guard let first = bytes.first, let last = bytes.last, bytes.count <= 63 else { return false }
    let alphanumeric: (UInt8) -> Bool = { (0x61...0x7A).contains($0) || (0x30...0x39).contains($0) }
    return alphanumeric(first) && alphanumeric(last) && bytes.allSatisfy { alphanumeric($0) || $0 == 0x2D }
  }
}

/// `MadeAppHostedUrl` (artifacts.ts): an https link with a host and no credentials, printable ASCII with no white
/// space, at most `ARTIFACT_LIMITS.URL_CHARS`. History's hosted link is one, and since PB-8 a URL page's `link`.
/// AP-7d (2026-12-04).
public enum MadeAppHostedURL {
  public static func isLink(_ raw: String) -> Bool {
    guard raw.utf16.count <= ArtifactRootURL.maxChars, raw.hasPrefix("https://"), raw.count > "https://".count,
      raw.unicodeScalars.allSatisfy({ (0x21...0x7E).contains($0.value) }),
      let url = URLComponents(string: raw), url.scheme == "https", let host = url.host, !host.isEmpty
    else { return false }
    return url.user == nil && url.password == nil
  }
}

/// A3 (2026-12-03) — an app's dealt icon (`DealtIcon`, contracts `dealt-icons.ts`, AP-D2 (a), AP-D3 (a)): the pattern and
/// the palette it was dealt, the maker's glyph when it named one, and the desktop that serves the picture drawn. The
/// phone never deals and never draws the shader: it fetches an app's picture (`ArtifactViewRow.dealtIconURL`). Every
/// part must be a plain path word (`[a-z0-9-]`), since the address is made from them; one that is not costs the deal,
/// never the row. *AP-7d (2026-12-04): an APP's alone. A page is never dealt, so no page row is read with one.*
public struct DealtIcon: Sendable, Equatable {
  public let pattern: String
  public let palette: String
  public let glyph: String?
  public let servedBy: String?

  public init?(json: JSONValue?) {
    guard let pattern = json?["pattern"]?.stringValue, Self.isWord(pattern),
      let palette = json?["palette"]?.stringValue, Self.isWord(palette)
    else { return nil }
    self.pattern = pattern
    self.palette = palette
    glyph = json?["glyph"]?.stringValue.flatMap { Self.isWord($0) ? $0 : nil }
    servedBy = json?["servedBy"]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
  }

  /// `DEALT_ICON.ENGINE`: the drawing's version, in every address.
  public static let engine = 1
  /// `DEALT_ICON.SIZES`: the served squares, in pixels.
  public static let sizes = [64, 128, 256, 512]

  /// `dealtIconSizeFor`: the smallest served square of at least `pixels`, else the largest.
  public static func size(for pixels: Double) -> Int {
    sizes.first { Double($0) >= pixels } ?? sizes[sizes.count - 1]
  }

  /// `dealtIconPath`: `icons/v1/<pattern>.<palette>[.<glyph>]/<px>.png`, never stored; nil for a square that is not
  /// served. AP-3 (2026-12-04): an app's picture stands under its own listener
  /// (`ArtifactViewRow.dealtIconURL`), and a page's is served nowhere. *(A3's `url(previewsBase:)` went with the
  /// previews serve's address.)*
  public func path(px: Int) -> String? {
    guard Self.sizes.contains(px) else { return nil }
    let face = [pattern, palette, glyph].compactMap { $0 }.joined(separator: ".")
    return "icons/v\(Self.engine)/\(face)/\(px).png"
  }

  /// `[a-z][a-z0-9-]*`, at most 32: a word that can stand in a path.
  static func isWord(_ word: String) -> Bool {
    guard let first = word.unicodeScalars.first, word.utf8.count <= 32, (0x61...0x7A).contains(first.value) else {
      return false
    }
    return word.unicodeScalars.allSatisfy {
      (0x61...0x7A).contains($0.value) || (0x30...0x39).contains($0.value) || $0 == "-"
    }
  }
}

/// `IndexApp` — one app as the fold answers it: the SERVING row, with what the door joins.
public struct IndexAppRow: Sendable, Equatable, Identifiable {
  /// `${device}:${appId}` of the serving row. Opaque: compared, never parsed.
  public let appKey: String
  /// The app's fold key, stable across desktops: what the phone's ledger of opens names.
  public let foldKey: String
  public let device: String
  public let appId: String
  public let devices: [String]
  public let presentationId: String
  public let title: String
  public let filename: String
  /// rosetta's agent kind. An open grammar, never compared to a literal (R23b).
  public let kind: String?
  /// The catalog id it maps to. An open grammar, never compared to a literal (R23b).
  public let provider: String?
  public let sessionId: String
  public let timelineId: String
  public let versions: Int64
  public let publishedAt: Int64?
  public let capturedAt: Int64?
  public let availability: MadeAppAvailability
  public let hostedUrl: String?
  /// rosetta 0.1.4's: `> 0` is a page served without its files ("page only"). Absent is unknown.
  public let droppedFiles: Int64?
  public let preview: MadeAppPreview?
  /// Item 588 (2026-11-19): why it has no preview of its page yet. Absent (nil) is no state: today's line.
  public let previewState: MadeAppPreviewState?
  public let projectKey: String?
  /// The project's deal index, the fallback icon's colour (MA-D10 (b)).
  public let ink: Int64?
  public let kept: Bool
  public let hidden: Bool
  public let openable: Bool
  /// PB-8 (2026-12-04): which kind of page it is, by History's default (every row of this door is a page): `file`, its
  /// own bytes kept, which its desktop serves; `url`, a URL page with only its hosted link, opened in Safari. Nil:
  /// neither (it cannot open here), a word this build has not heard, or a home from before the field. *(AP-7d: its
  /// `icon` went, since a page is never dealt; an older home's `icon` rides unread.)*
  public let pageSource: PageSource?
  /// A3: shared right now through the public door (PB-2's `public: true`, AP-D9 (a)).
  public let isPublic: Bool
  /// A3: when the person last opened it from any of their devices, epoch ms, as the home records it (AP-D8 (a)'s
  /// `openedAt`). Absent: never opened, or a home from before the record.
  public let openedAt: Int64?
  public let unknownFields: [String]

  public var id: String { appKey }

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "IndexApp", value: json)
    appKey = try object.requiredString("appKey")
    foldKey = try object.requiredString("foldKey")
    device = try object.requiredString("device")
    appId = try object.requiredString("appId")
    devices = (object.array("devices") ?? []).compactMap(\.stringValue)
    presentationId = try object.requiredString("presentationId")
    title = try object.requiredString("title")
    filename = try object.requiredString("filename")
    kind = object.string("kind")
    provider = object.string("provider")
    sessionId = try object.requiredString("sessionId")
    timelineId = try object.requiredString("timelineId")
    versions = object.int("versions") ?? 0
    publishedAt = object.int("publishedAt")
    capturedAt = object.int("capturedAt")
    availability = MadeAppAvailability(wire: object.string("availability"))
    hostedUrl = object.string("hostedUrl")
    droppedFiles = object.int("droppedFiles")
    preview = MadeAppPreview(json: object.value("preview"))
    // a missing state, or one that is not a word, is none (today's line); a word not heard is `unknown`
    previewState = object.string("previewState").map(MadeAppPreviewState.init(wire:))
    projectKey = object.string("projectKey")
    ink = object.int("ink")
    kept = object.bool("kept") == true
    hidden = object.bool("hidden") == true
    openable = object.bool("openable") == true
    pageSource = object.string("pageSource").flatMap(PageSource.init(rawValue:))
    isPublic = object.bool("public") == true
    openedAt = object.int("openedAt").flatMap { $0 >= 0 ? $0 : nil }
    for known in ["rootSessionId", "byteLen", "digest", "nativeId", "description", "place"] {
      _ = object.value(known)
    }
    unknownFields = object.unknownFields
  }
}

/// PB-8's `PageSource`: a page served from its own kept bytes (`file`) or a URL page (`url`).
public enum PageSource: String, Sendable, Equatable, CaseIterable {
  case file
  case url
}

/// `IndexAppsSource` — a desktop's standing in an apps answer: `IndexCatalogSource` and two facts of its own.
public struct IndexAppsSource: Sendable, Equatable, Identifiable {
  public let device: String
  public let name: String?
  public let isSelf: Bool
  /// DS-L8: asleep is a state, never a blank. A word this build has not heard is kept and drawn as not live.
  public let state: AgentMeshDeviceState
  /// How many of this desktop's rows the answering table holds, before the fold.
  public let rows: Int64
  /// rosetta's `canonical_ready`. Absent: unknown (an older desktop, or one not heard yet).
  public let libraryReady: Bool?
  /// The root https URL of its previews serve. One this build cannot read is no base (AH §6).
  public let previewsBase: String?

  public var id: String { device }

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "IndexAppsSource", value: json)
    device = try object.requiredString("device")
    name = object.string("name")
    isSelf = object.bool("self") ?? false
    state = AgentMeshDeviceState(wire: object.string("state") ?? "live")
    rows = object.int("rows") ?? 0
    libraryReady = object.bool("libraryReady")
    previewsBase = object.string("previewsBase").flatMap { ArtifactRootURL.isClaim($0) ? $0 : nil }
  }
}

/// `IndexAppsResult` — a page of the fold, newest first; `cursor` continues it, and `clipped` says a tailnet caller's
/// page was cut.
public struct IndexAppsResult: Sendable, Equatable {
  public let rows: [IndexAppRow]
  public let cursor: String?
  public let sources: [IndexAppsSource]
  public let clipped: Bool
  /// Rows this build could not read, by reason: one bad row is not a bad page.
  public let droppedRows: [String]
  public let unknownFields: [String]

  public init(json: JSONValue) throws {
    var object = try WireObject(shape: "IndexAppsResult", value: json)
    var dropped: [String] = []
    rows = try object.rows("rows", IndexAppRow.init(json:), dropped: &dropped)
    cursor = object.string("cursor")
    sources = object.optionalRows("sources", IndexAppsSource.init(json:), dropped: &dropped)
    clipped = object.bool("clipped") == true
    droppedRows = dropped
    unknownFields = object.unknownFields
  }
}

/// An apps refusal (`MadeAppOpenRefusal`): the UNAVAILABLE details of `{service: "apps", state}`. The list door answers
/// `library-reading`; the others are `artifact.open`'s, which the phone does not call before MA-5.
public struct MadeAppRefusal: Sendable, Equatable {
  /// `MADE_APP_OPEN_REFUSAL_STATES`, each spelled as registries.ts spells it.
  public enum State: String, Sendable, Equatable, CaseIterable {
    case exportUnbuilt = "export-unbuilt"
    case notKept = "not-kept"
    case tooLarge = "too-large"
    case unsupported = "unsupported"
    case reading = "library-reading"
    case exportFailed = "export-failed"
    case notLinked = "not-linked"
  }

  /// `MADE_APP_OPEN.SERVICE`
  public static let service = "apps"

  public let state: State
  /// The desktop the refusal is about, when it was carried there.
  public let device: String?

  public init?(details: JSONValue?) {
    guard details?["service"]?.stringValue == Self.service,
      let word = details?["state"]?.stringValue,
      let state = State(rawValue: word)
    else { return nil }
    self.state = state
    device = details?["device"]?.stringValue
  }
}
