import FieldAgents
import FieldProduct
import Foundation

// A3 (2026-12-03; AP-D1 (a), AP-D4 (a)) — what a row is on the shelf, and what made it. An app runs: it has its own
// address and keeps its own state (a folder you published, a live server, an app with data), and wears an icon. A page
// is made to be looked at (an agent's artifact, an HTML file), and wears a card with its maker's seal. One rule sorts
// every row, here, so the shelf, Recent and a session's stack never disagree.
// AP-3 (2026-12-04): the rule was the door a row comes from. A row of the `artifact.*` doors
// (`ArtifactViewRow`) was an APP; a row of `index.apps.*` (`IndexAppRow`) was a PAGE, always.
// *AP-7d (2026-12-04; AP-D1 of Apps and Pages as decided that day: an app and a page are two kinds, declared at
// publish):* the rule is the DECLARED kind, never the door. Every row of `index.apps.*` is a page (History's default:
// what History finds is published as a page with no one asking). A row of the apps' door is what its publish declared
// it (`ArtifactViewRow.declaresPage`: `published.kind` is `page`, or the row is a URL page, `kind: "link"`), and an
// app otherwise. `AppsThing.of` reads it, once, for every row of the apps' door.

/// The two shapes on one shelf: an icon (an app) or a card (a page).
enum AppsShape: Equatable, Sendable {
  case app
  case page
}

/// One thing on the shelf, of either kind: everything the star, Recent, Share and the frame need of it, read the same
/// way for every kind.
enum AppsThing: Equatable, Identifiable, Sendable {
  /// An app: a row of the apps' door its publish did not declare a page (a live server, a served folder, a published
  /// app). It wears an icon.
  case app(ArtifactViewRow)
  /// A page History found (`index.apps.*`). It wears a card.
  case page(IndexAppRow)
  /// AP-7d — a page its publish declared one (a row of the apps' door, `published.kind: "page"`), or a URL page
  /// published with no file (`kind: "link"`). It wears a card, as History's pages do.
  case published(ArtifactViewRow)

  /// A row of the apps' door, as its publish declared it: the one place the kind is read.
  static func of(_ row: ArtifactViewRow) -> AppsThing {
    row.declaresPage ? .published(row) : .app(row)
  }

  /// The declared kind decides: an app wears an icon, and either kind of page a card.
  var shape: AppsShape {
    switch self {
    case .app: .app
    case .page, .published: .page
    }
  }

  /// The wire's word for it. A published page is named by the target id its row carries (`published.pageId`); one
  /// whose id this build cannot read has none, so nothing can name it to its desktop (its star, Share and open record
  /// say so, and it still opens).
  var target: AppTarget? {
    switch self {
    case .app(let app): .app(artifactId: app.artifactId)
    case .page(let page): .page(appId: page.appId)
    case .published(let row): row.published?.pageId.map { .page(appId: $0) }
    }
  }

  /// Its key in the phone's kept stores (`WebAppStores`): its target's key, and for a published page with no target
  /// its own id, which is never a target's.
  var storeKey: String { target?.key ?? id }

  /// Its row's key on the shelf and in the zoom: a page's `appKey`, an app's or a published page's target key, and a
  /// published page whose target this build cannot read `published:<artifactKey>`. Never shared by two rows.
  var id: String {
    switch self {
    case .app, .published: target?.key ?? "published:\(row?.artifactKey ?? "")"
    case .page(let page): page.appKey
    }
  }

  /// Its key in the phone's ledger of opens: a page's fold key (as the ledger has always named pages), an app's or a
  /// published page's target key (`app:<artifactId>`, `page:<pageId>`: one colon, which no fold key is).
  var openKey: String {
    switch self {
    case .app, .published: id
    case .page(let page): page.foldKey
    }
  }

  var title: String {
    switch self {
    case .app(let row), .published(let row): row.title
    case .page(let page): page.title
    }
  }

  /// A favorite (AW-D7 (a): the star is Keep renamed).
  var kept: Bool {
    switch self {
    case .app(let row), .published(let row): row.kept
    case .page(let page): page.kept
    }
  }

  /// Shared right now (AP-D9 (a)).
  var isPublic: Bool {
    switch self {
    case .app(let row), .published(let row): row.isPublic
    case .page(let page): page.isPublic
    }
  }

  /// When the person last opened it on any device, as the home records it (AP-D8 (a)).
  var openedAt: Int64? {
    switch self {
    case .app(let row), .published(let row): row.openedAt
    case .page(let page): page.openedAt
    }
  }

  /// Its order and its day: a History page's `publishedAt ?? capturedAt`, a row of the apps' door's `publishedAt`.
  var at: Int64 {
    switch self {
    case .app(let row), .published(let row): row.publishedAt
    case .page(let page): MadeAppFacts.at(page)
    }
  }

  /// The project its row names: a History page's `projectKey`, a published thing's `published.projectKey`.
  var projectKey: String? {
    switch self {
    case .app(let row), .published(let row): row.published?.projectKey
    case .page(let page): page.projectKey
    }
  }

  /// That project's ink, joined beside it.
  var ink: Int64? {
    switch self {
    case .app(let row), .published(let row): row.published?.ink
    case .page(let page): page.ink
    }
  }

  /// AP-7d — a URL page's own link, opened in Safari and never in the frame: a `link` row's `link`, or a History row
  /// whose `pageSource` is `url`, by its hosted link. Nil for every other thing, and for a URL page whose link this
  /// build cannot read (its honest screen says it cannot open).
  var link: String? {
    switch self {
    case .app: nil
    case .published(let row): row.kind == ArtifactViewRow.linkKind ? row.link : nil
    case .page(let page):
      page.pageSource == .url ? page.hostedUrl.flatMap { MadeAppHostedURL.isLink($0) ? $0 : nil } : nil
    }
  }

  /// AP-7d — whether it is a URL page: a page with no file VibeField keeps, only its link (whether or not the link
  /// could be read).
  var isURLPage: Bool {
    switch self {
    case .app: false
    case .published(let row): row.kind == ArtifactViewRow.linkKind
    case .page(let page): page.pageSource == .url
    }
  }

  /// An app.
  var app: ArtifactViewRow? {
    if case .app(let app) = self { return app }
    return nil
  }

  /// A page History found.
  var page: IndexAppRow? {
    if case .page(let page) = self { return page }
    return nil
  }

  /// A page its publish declared one.
  var published: ArtifactViewRow? {
    if case .published(let row) = self { return row }
    return nil
  }

  /// Its row of the apps' door, an app's or a published page's: opened from the address the row holds.
  var row: ArtifactViewRow? {
    switch self {
    case .app(let row), .published(let row): row
    case .page: nil
    }
  }
}

/// What made a page, as its seal says it (AP-D4 (a)): the agent's mark through the catalog (R23b, never a literal), or
/// a file's when no agent is named.
enum AppsMaker: Equatable, Sendable {
  /// The catalog's mark key, the one `AgentGlyph` draws, and the agent's label.
  case agent(mark: String, label: String)
  /// An HTML file with no agent behind it.
  case file

  /// AP-7d (2026-12-04) — an agent the row does not name: a published row from before PB-8b says an agent published it
  /// and never which, so its seal wears the file's mark (DESIGN.md §8, AP-7d).
  case someAgent

  static func of(_ row: IndexAppRow, catalog: AgentCatalog) -> AppsMaker {
    of(provider: row.provider, catalog: catalog) ?? .file
  }

  /// The one rule for a seal (AP-D4 (a)): a row's `provider` through the catalog, its mark and its label (R23b, never
  /// a literal). Nil when the row names none.
  static func of(provider: String?, catalog: AgentCatalog) -> AppsMaker? {
    guard let provider, !provider.isEmpty else { return nil }
    let id = AgentProvider(rawValue: provider)
    let entry = catalog.entry(for: id)
    return .agent(mark: id.markKey(with: entry), label: id.displayName(with: entry))
  }

  /// AP-7d — what made a card of either kind: a History page's agent through the catalog. PB-8b (2026-12-04): a
  /// published row's maker by the same rule (`published.provider`, the catalog's id); with none, "an agent" or a file,
  /// by who published the one on show.
  static func of(_ thing: AppsThing, catalog: AgentCatalog) -> AppsMaker {
    switch thing {
    case .page(let page): of(page, catalog: catalog)
    case .app(let row), .published(let row):
      of(provider: row.published?.provider, catalog: catalog) ?? (row.published?.by == agentWord ? .someAgent : .file)
    }
  }

  /// `ArtifactPublishedFacts.by`'s word for an agent.
  static let agentWord = "agent"

  /// What VoiceOver says of the seal.
  var spoken: String {
    switch self {
    case .agent(_, let label): "Made by \(label)"
    case .someAgent: "Made by an agent"
    case .file: "A file"
    }
  }
}
