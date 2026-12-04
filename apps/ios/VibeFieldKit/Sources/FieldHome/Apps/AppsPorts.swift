import CryptoKit
import FieldProduct
import Foundation

// A3 (2026-12-03) — the shelf's seams that other slices fill, each a small port with an honest answer until then:
// Recent's "opened last, on any device" (AP-D8 (a), the home's `openedAt`), a public row (AP-D9 (a), PB-2's `public`)
// and an app's dealt picture (AP-D2 (a), A2's `icon`). None is drawn from a guess: until the home sends them, Recent is
// what this phone opened, nothing wears the globe, and an icon is the fallback.
// AP-3 (2026-12-04): each takes a thing of either kind, and `AppTarget` names it on the wire.

/// AP-3 (2026-12-04) — the wire's word for a thing of either kind: contracts' `AppTarget`
/// (`{kind: "app", artifactId} | {kind: "page", appId}`; pb1's `ShareTarget`, the shelf's mark target). Declared here,
/// under the same name, until those contracts are under this branch; the star, Recent, Share and the frame name the
/// thing by it, never by an `appId` alone.
enum AppTarget: Hashable, Sendable {
  case app(artifactId: String)
  case page(appId: String)

  var shape: AppsShape {
    switch self {
    case .app: .app
    case .page: .page
    }
  }

  /// The wire's object.
  var json: JSONValue {
    switch self {
    case .app(let artifactId): .object(["kind": .string("app"), "artifactId": .string(artifactId)])
    case .page(let appId): .object(["kind": .string("page"), "appId": .string(appId)])
    }
  }

  /// `appTargetKey`: `app:<artifactId>` or `page:<appId>`, the kind and the id.
  var key: String {
    switch self {
    case .app(let artifactId): "app:\(artifactId)"
    case .page(let appId): "page:\(appId)"
    }
  }
}

/// What Recent holds: what this account opened last, newest first, by each thing's `openKey`.
enum AppsRecentSource {
  /// The home's record (each row's `openedAt`, pages' and apps' alike: every device's opens) when any row carries one,
  /// newest first; else this phone's own ledger, as a home from before the record answers.
  static func opened(phone: [String], things: [AppsThing]) -> [String] {
    let recorded = things.compactMap { thing in thing.openedAt.map { (key: thing.openKey, at: $0) } }
    guard !recorded.isEmpty else { return phone }
    var seen = Set<String>()
    return recorded.sorted { $0.at > $1.at }.map(\.key).filter { seen.insert($0).inserted }
  }

  /// The same, over a feed's reading: its pages and the apps' door's rows, each as its publish declared it.
  static func opened(phone: [String], reading: AppsFeed.Reading) -> [String] {
    opened(phone: phone, things: reading.apps.map(AppsThing.page) + reading.live.map(AppsThing.of))
  }
}

/// AP-D9 (a): which things anyone with their link can open, as the Mac's share says it.
enum AppsReach {
  /// The door's answer: a row the home marks shared right now (PB-2's `public: true`), an app's or a page's.
  static let doorSays: @Sendable (AppsThing) -> Bool = { $0.isPublic }
  /// Nothing is public, so nothing wears the globe.
  static let none: @Sendable (AppsThing) -> Bool = { _ in false }

  /// A fixture's answer, for tests and the stills: the things named (by `id`) are public.
  static func fixture(_ ids: Set<String>) -> @Sendable (AppsThing) -> Bool {
    { ids.contains($0.id) }
  }
}

/// A3 (AP-D2 (a)) — where an app's dealt picture is fetched from: under the app's own listener, beside its thumbnail
/// (`ArtifactViewRow.dealtIconURL`), at the smallest served square for the pixels drawn. Nil while it is not dealt,
/// not drawn yet, or its URL is not bound: then the icon is the fallback. AP-3 (2026-12-04): an APP's
/// alone; a page wears its preview as its card and never an icon on a shelf. *(A3 read it off a page's row and the
/// previews serve of the desktop that drew it; the address moved at AP-3.)*
struct AppsDealtPicture: Equatable {
  let url: String
  /// The picture's key in the phone's cache: the SHA-256 of its address, which never changes bytes (the engine's
  /// version is in it).
  let key: String

  static func of(_ app: ArtifactViewRow, pixels: Double) -> AppsDealtPicture? {
    guard let url = app.dealtIconURL(px: DealtIcon.size(for: pixels)) else { return nil }
    let key = SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
    return AppsDealtPicture(url: url, key: key)
  }
}

/// AP-7d (2026-12-04) — where a published page's preview is fetched from: the still its desktop drew of it, under its
/// own listener (`ArtifactView.thumbnailUrl`, which the home binds beside the row's URL). Nil with no still, or one that
/// does not stand under the row's own bound URL: then its card is the fill. A URL page has neither.
struct AppsServedPreview: Equatable {
  let url: String
  /// Its key in the phone's cache: the SHA-256 of its address, which names its revision (`?v=`).
  let key: String

  static func of(_ row: ArtifactViewRow) -> AppsServedPreview? {
    guard let root = row.url, let url = row.thumbnailUrl else { return nil }
    let base = root.hasSuffix("/") ? String(root.dropLast()) : root
    guard url.hasPrefix("\(base)\(ArtifactViewRow.previewRoute)/") else { return nil }
    let key = SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
    return AppsServedPreview(url: url, key: key)
  }
}

/// A4 — which things a reading proves the phone still holds, for their kept stores (`WebAppStores`), each kind by its
/// own door: only a complete live reading of that door proves it. A walk the phone clipped, a library still reading, a
/// home that does not answer, or answered what this build cannot read, proves nothing of its kind, and no store of that
/// kind goes on it. A store's key is its thing's target key (`AppTarget.key`).
/// AP-7d (2026-12-04): a page's stores are kept by two doors now, History's pages (`index.apps.*`) and the pages the
/// apps' door's publishes declared, both keyed `page:<appId>`, which cannot be told apart by key. So the pages' proof
/// stands only when both doors have answered whole (a home that does not offer the apps' door to this phone has no
/// published page this phone could have opened), and holds the pages of both.
enum AppsKeptStores {
  /// One kind's proof: the keys it holds, and the stores it speaks for.
  struct Proof: Equatable {
    let shape: AppsShape
    let held: Set<String>

    /// Whether a store's key is of this proof's kind. A key with no kind's prefix is a page's, as A4's first stores
    /// were keyed by the bare `appId`.
    func speaksFor(_ key: String) -> Bool {
      switch shape {
      case .app: key.hasPrefix("app:")
      case .page: !key.hasPrefix("app:")
      }
    }
  }

  static func proofs(_ reading: AppsFeed.Reading) -> [Proof] {
    var proofs: [Proof] = []
    let rows = reading.live.map(AppsThing.of)
    let liveAnswered = reading.livePhase == .live || reading.livePhase == .refused
    if reading.phase == .live, !reading.clipped, liveAnswered {
      let found = reading.apps.map { AppTarget.page(appId: $0.appId).key }
      let published = reading.livePhase == .live ? rows.filter { $0.shape == .page }.map(\.storeKey) : []
      proofs.append(Proof(shape: .page, held: Set(found + published)))
    }
    if reading.livePhase == .live {
      let apps = rows.compactMap(\.app).map { AppTarget.app(artifactId: $0.artifactId).key }
      proofs.append(Proof(shape: .app, held: Set(apps)))
    }
    return proofs
  }
}
