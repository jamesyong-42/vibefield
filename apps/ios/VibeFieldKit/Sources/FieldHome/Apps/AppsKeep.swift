import FieldProduct
import Foundation

// MA-3h (Keep), K4 — the phone keeps an app through its home: `artifact.mark {foldKey, kept}`, which the home answers
// and its settings document carries to every desktop (the short path, picked 2026-11-13). The long press offers it
// (DESIGN.md §8 "The phone's Apps"); Versions waits for its view, which is undrawn. The shelf learns of a keep from the
// door's next page, read on the home's ping, as it learns everything else: nothing here writes a row.
// A3 (2026-12-03; AW-D7 (a)): a person sees Keep as the star, Favorites. The act, its door and its wire keep the word
// `keep` until the one rename; every word on the screen says Favorites.

/// One act of the long press on an app's icon or a page's card.
enum AppsTileAct: Hashable {
  case open, keep, stopKeeping, about

  var word: String {
    switch self {
    case .open: "Open"
    case .keep: AppsFavoriteWords.add
    case .stopKeeping: AppsFavoriteWords.remove
    case .about: "About this app"
    }
  }

  /// §8's order: Open, Add to Favorites (or Remove from Favorites), About this app. Versions joins when its view is
  /// drawn.
  static func of(_ app: IndexAppRow) -> [AppsTileAct] { of(kept: app.kept) }

  /// AP-3: the same for a thing of either kind.
  static func of(kept: Bool) -> [AppsTileAct] {
    [.open, kept ? .stopKeeping : .keep, .about]
  }
}

/// The star's words (The App Window v0.2, AW-D6 (a), AW-D7 (a)): the long press's acts and what VoiceOver says of the
/// frame's star.
enum AppsFavoriteWords {
  static let add = "Add to Favorites"
  static let remove = "Remove from Favorites"

  /// What the star says, by whether it is on.
  static func star(on: Bool) -> String { on ? remove : add }
}

/// What a favorite the home did not take says (MA-L10: words, never a code): DESIGN.md §9 "Keep's words", the pick,
/// in Favorites' words since AW-D7 (a). Its fourth and fifth lines are the phone's. Its first and third are the desk's,
/// said here too for the same two refusals: the lean, picked 2026-11-15.
enum AppsKeepWords {
  static func failed(_ error: (any Error)?, kept: Bool, title: String, shape: AppsShape = .page) -> String {
    let refusal = error as? FieldProductError
    // a home from before 3h, which has no intent to write (MA-3e's `intent-unbuilt`): the card's first line
    if refusal?.kind == "UNAVAILABLE", refusal?.details?["service"]?.stringValue == MadeAppRefusal.service {
      return "Favorites aren't ready yet."
    }
    // AP-3 (2026-12-04): an app's star is the door's second form, which a home from before it cannot read
    if shape == .app, refusal?.kind == "INVALID_PARAMS" { return "Favorites aren't ready yet." }
    // a removal that failed: the card's fifth line
    guard kept else { return "Couldn't remove \(title) from Favorites." }
    // past MADE_APP_LIMITS.INTENTS, which no retry changes until one is removed: the card's third line
    if refusal?.kind == "RESOURCE_EXHAUSTED" {
      return "You have as many favorites as VibeField holds. Remove one to add \(title)."
    }
    // the card's fourth line
    return "Couldn't add \(title) to Favorites."
  }
}
