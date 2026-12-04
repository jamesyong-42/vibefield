import CryptoKit
import Foundation
import WebKit

// SP-4c — where an app's page keeps what it saves. Ephemeral for the first cut: a store
// that survives launches would let an agent's page keep cookies, storage and caches on the phone, and what survives,
// what removing an app clears and what a backup carries are still to be ruled. The choice
// is the one line `chosen`.
// A4 (2026-12-03; PB-3's "a kept store per app on the phone", The Apps Track) — the store is kept now, one per app,
// apart from every other app's, and the reason above is answered here, each part in one place:
// - What survives: the page's own storage (its cookies, local storage and IndexedDB), across opens and launches. Its
//   caches do not: every one is dropped when its page is let go (`WebAppStore.dropped`), service workers with them,
//   so an app keeps what it wrote and never a copy of what it fetched or code that runs without its page.
// - What removing an app clears: its store, once its row has left every desktop the home answers for (a complete
//   reading of the shelf, never a clipped one or a refused one: `WebAppStores.gone`); and every app's at sign-out.
// - What a backup carries: what it carries of the phone's other app data. WebKit keeps the stores in the app's own
//   Library, which iOS backs up, and nothing here moves them out of it.

public enum WebAppStore: Sendable, Equatable {
  /// Each open starts clean; the warm app keeps its store for its ten minutes, and a released view's goes with it.
  case ephemeral
  /// One store per app, kept across launches.
  case perApp

  /// THE choice. A4 (2026-12-03): kept, one per app. *(Ephemeral from SP-4c until then.)*
  public static let chosen: WebAppStore = .perApp

  /// A per-app store's identifier: a UUID from the app's id, the same on every launch (RFC 9562 §5.8's layout over
  /// SHA-256: version 8, the variant bits set).
  public static func identifier(appId: String) -> UUID {
    var bytes = Array(SHA256.hash(data: Data("vibefield.app-store.\(appId)".utf8)).prefix(16))
    bytes[6] = (bytes[6] & 0x0F) | 0x80
    bytes[8] = (bytes[8] & 0x3F) | 0x80
    return UUID(
      uuid: (
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7], bytes[8], bytes[9], bytes[10],
        bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
      ))
  }

  /// What a page's store lets go of when its page is let go: every cache, and every service worker.
  public static let dropped: Set<String> = [
    WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeFetchCache,
    WKWebsiteDataTypeOfflineWebApplicationCache, WKWebsiteDataTypeServiceWorkerRegistrations,
  ]
}

/// The kept stores this phone made, by app id, and their removal. The ledger is the phone's: WebKit names a store by
/// its identifier alone, which cannot be read back to an app, so the phone writes down each app it made one for.
@MainActor
public final class WebAppStores {
  /// The one ledger the app uses.
  public static let shared = WebAppStores(defaults: .standard)

  static let key = "vibefield.web.app-stores"

  /// Removes one store; tests hand in their own. A store a web view still uses is refused, and asked again next time.
  var remove: (UUID) async throws -> Void = { identifier in
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
      WKWebsiteDataStore.remove(forIdentifier: identifier) { error in
        if let error { done.resume(throwing: error) } else { done.resume() }
      }
    }
  }
  /// Every store WebKit holds for this app; tests hand in their own.
  var all: () async -> [UUID] = {
    await withCheckedContinuation { (done: CheckedContinuation<[UUID], Never>) in
      WKWebsiteDataStore.fetchAllDataStoreIdentifiers { done.resume(returning: $0) }
    }
  }

  private let defaults: UserDefaults

  public init(defaults: UserDefaults) {
    self.defaults = defaults
  }

  /// The apps this phone made a store for.
  public var appIds: Set<String> { Set(defaults.stringArray(forKey: Self.key) ?? []) }

  /// A store was made for `appId`.
  public func made(appId: String) {
    let next = appIds.union([appId])
    guard next != appIds else { return }
    defaults.set(next.sorted(), forKey: Self.key)
  }

  /// The apps whose stores go: every one the phone made a store for, of the kind a reading speaks for, that the shelf
  /// no longer holds.
  public nonisolated static func gone(
    made: Set<String>, held: Set<String>, among: (String) -> Bool = { _ in true }
  ) -> Set<String> {
    made.filter(among).subtracting(held)
  }

  /// A complete reading of the shelf holds these apps: every other app's store goes, of the kind the reading speaks
  /// for (`among`). AP-4 (2026-12-04): the kit keys a store by its thing's target key, and each kind's door proves its
  /// own, so a reading of the pages never costs an app its store, nor the other way.
  public func keep(only held: Set<String>, among: (String) -> Bool = { _ in true }) async {
    for appId in Self.gone(made: appIds, held: held, among: among).sorted() {
      do {
        try await remove(WebAppStore.identifier(appId: appId))
        forget(appId)
      } catch {
        continue
      }
    }
  }

  /// Sign-out: every app's store goes, the ones the ledger names and any other WebKit still holds for this app (the
  /// app makes no store by identifier but these).
  public func removeAll() async {
    let named = appIds.map { WebAppStore.identifier(appId: $0) }
    for identifier in Set(named + (await all())) {
      try? await remove(identifier)
    }
    defaults.removeObject(forKey: Self.key)
  }

  private func forget(_ appId: String) {
    defaults.set(appIds.subtracting([appId]).sorted(), forKey: Self.key)
  }
}
