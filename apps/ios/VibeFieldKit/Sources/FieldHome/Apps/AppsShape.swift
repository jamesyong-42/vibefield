import FieldAgents
import FieldProduct
import Foundation

// A3 (2026-12-03; AP-D1 (a), AP-D4 (a)) — what a row is on the shelf, and what made it. An app runs: it has its own
// address and keeps its own state (a folder you published, a live server, an app with data), and wears an icon. A page
// is made to be looked at (an agent's artifact, an HTML file), and wears a card with its maker's seal. One rule sorts
// every row, here, so the shelf, Recent and a session's stack never disagree.
// AP-3 (2026-12-04): the rule is the door a row comes from. A row of the `artifact.*` doors
// (`ArtifactViewRow`) is an APP; a row of `index.apps.*` (`IndexAppRow`) is a PAGE, always. A page an agent later
// publishes (PB-1) is a new app with its own row; nothing links the two or hides the page in this build (AP-D1 of Apps
// and Pages' "changes shape once" is not built). *(A3's `AppsShapes` port, which called every index row a page until
// the phone read apps, went with it.)*

/// The two shapes on one shelf.
enum AppsShape: Equatable, Sendable {
  case app
  case page
}

/// One thing on the shelf, of either kind: everything the star, Recent, Share and the frame need of it, read the same
/// way for both.
enum AppsThing: Equatable, Identifiable, Sendable {
  case app(ArtifactViewRow)
  case page(IndexAppRow)

  /// The door it came from decides.
  var shape: AppsShape {
    switch self {
    case .app: .app
    case .page: .page
    }
  }

  /// The wire's word for it.
  var target: AppTarget {
    switch self {
    case .app(let app): .app(artifactId: app.artifactId)
    case .page(let page): .page(appId: page.appId)
    }
  }

  /// Its row's key on the shelf and in the zoom: a page's `appKey`, an app's target key. Never shared by two rows.
  var id: String {
    switch self {
    case .app: target.key
    case .page(let page): page.appKey
    }
  }

  /// Its key in the phone's ledger of opens: a page's fold key (as the ledger has always named pages), an app's target
  /// key (`app:<artifactId>`, one colon, which no fold key is).
  var openKey: String {
    switch self {
    case .app: target.key
    case .page(let page): page.foldKey
    }
  }

  var title: String {
    switch self {
    case .app(let app): app.title
    case .page(let page): page.title
    }
  }

  /// A favorite (AW-D7 (a): the star is Keep renamed).
  var kept: Bool {
    switch self {
    case .app(let app): app.kept
    case .page(let page): page.kept
    }
  }

  /// Shared right now (AP-D9 (a)).
  var isPublic: Bool {
    switch self {
    case .app(let app): app.isPublic
    case .page(let page): page.isPublic
    }
  }

  /// When the person last opened it on any device, as the home records it (AP-D8 (a)).
  var openedAt: Int64? {
    switch self {
    case .app(let app): app.openedAt
    case .page(let page): page.openedAt
    }
  }

  /// Its order and its day: a page's `publishedAt ?? capturedAt`, an app's `publishedAt`.
  var at: Int64 {
    switch self {
    case .app(let app): app.publishedAt
    case .page(let page): MadeAppFacts.at(page)
    }
  }

  var app: ArtifactViewRow? {
    if case .app(let app) = self { return app }
    return nil
  }

  var page: IndexAppRow? {
    if case .page(let page) = self { return page }
    return nil
  }
}

/// What made a page, as its seal says it (AP-D4 (a)): the agent's mark through the catalog (R23b, never a literal), or
/// a file's when no agent is named.
enum AppsMaker: Equatable, Sendable {
  /// The catalog's mark key, the one `AgentGlyph` draws, and the agent's label.
  case agent(mark: String, label: String)
  /// An HTML file with no agent behind it.
  case file

  static func of(_ row: IndexAppRow, catalog: AgentCatalog) -> AppsMaker {
    guard let provider = row.provider, !provider.isEmpty else { return .file }
    let id = AgentProvider(rawValue: provider)
    let entry = catalog.entry(for: id)
    return .agent(mark: id.markKey(with: entry), label: id.displayName(with: entry))
  }

  /// What VoiceOver says of the seal.
  var spoken: String {
    switch self {
    case .agent(_, let label): "Made by \(label)"
    case .file: "A file"
    }
  }
}
