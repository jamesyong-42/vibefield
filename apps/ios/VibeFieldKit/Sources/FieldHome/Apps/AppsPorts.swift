import CryptoKit
import FieldProduct
import Foundation

// A3 (2026-12-03) — the shelf's seams that other slices fill, each a small port with an honest answer until then:
// Recent's "opened last, on any device" (AP-D8 (a), the home's `openedAt`), a public row (AP-D9 (a), PB-2's `public`)
// and an app's dealt picture (AP-D2 (a), A2's `icon`). None is drawn from a guess: until the home sends them, Recent is
// what this phone opened, nothing wears the globe, and an icon is today's.

/// What Recent holds: what this account opened last, newest first, by fold key.
enum AppsRecentSource {
  /// The home's record (the rows' `openedAt`: every device's opens, the shelf slice's) when any row carries one, newest
  /// first; else this phone's own ledger, as a home from before the record answers.
  static func opened(phone: [String], rows: [IndexAppRow]) -> [String] {
    let recorded = rows.compactMap { row in row.openedAt.map { (key: row.foldKey, at: $0) } }
    guard !recorded.isEmpty else { return phone }
    var seen = Set<String>()
    return recorded.sorted { $0.at > $1.at }.map(\.key).filter { seen.insert($0).inserted }
  }
}

/// AP-D9 (a): which rows anyone with their link can open, as the Mac's share says it.
enum AppsReach {
  /// The door's answer: a row the home marks shared right now (PB-2's `public: true`).
  static let doorSays: @Sendable (IndexAppRow) -> Bool = { $0.isPublic }
  /// Nothing is public, so nothing wears the globe.
  static let none: @Sendable (IndexAppRow) -> Bool = { _ in false }

  /// A fixture's answer, for tests and the stills: the rows named are public.
  static func fixture(_ appKeys: Set<String>) -> @Sendable (IndexAppRow) -> Bool {
    { appKeys.contains($0.appKey) }
  }
}

/// A3 (AP-D2 (a)) — where an app's dealt picture is fetched from: the address A2 derives, over the previews serve of
/// the desktop that drew it, at the smallest served square for the pixels drawn. Nil while it is not dealt, not yet
/// drawn, or its desktop names no serve: then the icon is today's.
struct AppsDealtPicture: Equatable {
  let url: String
  /// The picture's key in the phone's cache: the SHA-256 of its address, which never changes bytes (the engine's
  /// version is in it).
  let key: String

  static func of(_ app: IndexAppRow, sources: [IndexAppsSource], pixels: Double) -> AppsDealtPicture? {
    guard let icon = app.icon, let served = icon.servedBy,
      let base = sources.first(where: { $0.device == served })?.previewsBase
    else { return nil }
    let url = icon.url(previewsBase: base, px: DealtIcon.size(for: pixels))
    let key = SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
    return AppsDealtPicture(url: url, key: key)
  }
}

/// A4 — which apps a reading proves the phone still holds, for their kept stores (`WebAppStores`): only a complete
/// live reading proves it. A walk the phone clipped, a library still reading, a home that does not answer or answered
/// what this build cannot read proves nothing, and no store goes on it.
enum AppsKeptStores {
  static func held(_ reading: AppsFeed.Reading) -> Set<String>? {
    guard reading.phase == .live, !reading.clipped else { return nil }
    return Set(reading.apps.map(\.appId))
  }
}
