import Foundation
import Testing
import WebKit

@testable import FieldWeb

/// A4 (2026-12-03; PB-3's "a kept store per app on the phone") — an app's page keeps a store of its own, apart from
/// every other app's, and SP-4c's reason for an ephemeral one is answered where the store is chosen: what survives
/// (the page's own storage; its caches and service workers go when it is let go), what removing an app clears (its
/// store, once a complete reading no longer holds it; every app's at sign-out) and what a backup carries. The stores
/// themselves are WebKit's: these rows hold the choice, the identifiers and the ledger, never a real store.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@MainActor
@Suite("A4 — the kept store per app: the choice, its identifier, what goes and when")
struct WebAppStoreTests {
  /// A ledger on a defaults domain of its own, and a removal that records what it was asked.
  @MainActor
  private final class Rig {
    let suite = "vibefield.tests.app-stores.\(UUID().uuidString)"
    let defaults: UserDefaults
    let stores: WebAppStores
    var removed: [UUID] = []
    var refused: Set<UUID> = []

    init() {
      defaults = UserDefaults(suiteName: suite) ?? .standard
      stores = WebAppStores(defaults: defaults)
      stores.remove = { [unowned self] identifier in
        if self.refused.contains(identifier) { throw CancellationError() }
        self.removed.append(identifier)
      }
      stores.all = { [] }
    }

    /// The defaults domain goes with the row.
    func clean() {
      defaults.removePersistentDomain(forName: suite)
    }
  }

  @Test("the store is kept, one per app (ephemeral until A4)")
  func chosen() {
    #expect(WebAppStore.chosen == .perApp)
  }

  @Test("an app's identifier is the same on every launch, its own, and a version 8 UUID")
  func identifier() {
    let one = WebAppStore.identifier(appId: "app-1")
    let again = WebAppStore.identifier(appId: "app-1")
    let other = WebAppStore.identifier(appId: "app-2")
    #expect(one == again)
    #expect(one != other)
    let bytes = one.uuid
    #expect(bytes.6 >> 4 == 8)
    #expect(bytes.8 & 0xC0 == 0x80)
  }

  @Test("what a page's store lets go of at release: every cache and every service worker, never its own storage")
  func dropped() {
    let dropped = WebAppStore.dropped
    #expect(dropped.contains(WKWebsiteDataTypeDiskCache))
    #expect(dropped.contains(WKWebsiteDataTypeMemoryCache))
    #expect(dropped.contains(WKWebsiteDataTypeFetchCache))
    #expect(dropped.contains(WKWebsiteDataTypeServiceWorkerRegistrations))
    #expect(dropped.contains(WKWebsiteDataTypeLocalStorage) == false)
    #expect(dropped.contains(WKWebsiteDataTypeIndexedDBDatabases) == false)
    #expect(dropped.contains(WKWebsiteDataTypeCookies) == false)
  }

  @Test("the apps whose stores go are the ones the phone made a store for that the shelf no longer holds")
  func gone() {
    let gone = WebAppStores.gone(made: ["a", "b", "c"], held: ["b", "d"])
    #expect(gone == ["a", "c"])
  }

  @Test("AP-4: a reading speaks for its own kind's stores alone; another kind's stay, held or not")
  func goneAmongOneKind() {
    let made: Set<String> = ["page:a", "page:b", "app:x", "app:y"]
    let pages = WebAppStores.gone(made: made, held: ["page:b"], among: { !$0.hasPrefix("app:") })
    #expect(pages == ["page:a"])
    let apps = WebAppStores.gone(made: made, held: ["app:y"], among: { $0.hasPrefix("app:") })
    #expect(apps == ["app:x"])
  }

  @Test("the ledger writes down each app it made a store for, once")
  func ledger() {
    let rig = Rig()
    rig.stores.made(appId: "a")
    rig.stores.made(appId: "b")
    rig.stores.made(appId: "a")
    let ids = rig.stores.appIds
    #expect(ids == ["a", "b"])
    rig.clean()
  }

  @Test("a complete reading removes the stores of the apps it no longer holds; a refused removal is asked again")
  func keepOnly() async {
    let rig = Rig()
    for id in ["a", "b", "c"] { rig.stores.made(appId: id) }
    rig.refused = [WebAppStore.identifier(appId: "c")]
    await rig.stores.keep(only: ["b"])
    #expect(rig.removed == [WebAppStore.identifier(appId: "a")])
    let left = rig.stores.appIds
    #expect(left == ["b", "c"], "c's store was still in use: it stays in the ledger for the next reading")
    rig.refused = []
    await rig.stores.keep(only: ["b"])
    let after = rig.stores.appIds
    #expect(after == ["b"])
    rig.clean()
  }

  @Test("sign-out removes every app's store: the ledger's and any other WebKit holds, and forgets the ledger")
  func removeAll() async {
    let rig = Rig()
    rig.stores.made(appId: "a")
    let stray = UUID()
    rig.stores.all = { [stray] }
    await rig.stores.removeAll()
    let removed = Set(rig.removed)
    #expect(removed == [WebAppStore.identifier(appId: "a"), stray])
    let left = rig.stores.appIds
    #expect(left.isEmpty)
    rig.clean()
  }
}
