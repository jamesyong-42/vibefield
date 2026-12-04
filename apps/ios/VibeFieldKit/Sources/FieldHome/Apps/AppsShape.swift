import FieldAgents
import FieldProduct
import Foundation

// A3 (2026-12-03; AP-D1 (a), AP-D4 (a)) — what a row is on the shelf, and what made it. An app runs: it has its own
// address and keeps its own state (a folder you published, a live server, an app with data), and wears an icon. A page
// is made to be looked at (an agent's artifact, an HTML file), and wears a card with its maker's seal. One rule sorts
// every row, here, so the shelf, Recent and a session's stack never disagree.

/// The two shapes on one shelf.
enum AppsShape: Equatable, Sendable {
  case app
  case page
}

/// The port that says which rows are apps. The phone reads one door, `index.apps.*`, whose every row is a made app:
/// an agent's artifact or a page it presented, which PB-1's nouns call a page (a published app is an AH artifact,
/// `artifact.subscribe`, which the phone does not read yet). So every row the phone holds is a page, wearing a card,
/// until the phone reads published apps. The rule is this one place, so the day it changes it changes once.
struct AppsShapes: Sendable {
  let of: @Sendable (IndexAppRow) -> AppsShape

  /// PB-1's nouns: a made app is a page.
  static let madeAppsArePages = AppsShapes { _ in .page }

  /// A fixture's answer, for tests and the stills: the rows named are apps.
  static func apps(_ appKeys: Set<String>) -> AppsShapes {
    AppsShapes { appKeys.contains($0.appKey) ? .app : .page }
  }

  /// Every row an app: today's shelf, before A3.
  static let everyRowAnApp = AppsShapes { _ in .app }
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
