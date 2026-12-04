import CoreGraphics
import FieldProduct
import Foundation

// MA-6e — what opening an app lands on before MA-5 (Q1, decided 2026-11-09): the honest screen from the row's facts,
// with Open in ‹host› when it has a hosted link, and About. Since MA-5b-1 the phone asks `artifact.open` in a build
// that compiles the web host (`AppsOpenScreen`); this screen stands for every app that does not open there, and for
// every build that does not.

/// The screen an app zooms to while the phone cannot run it: its state's words and its one act (MA-L10).
struct AppsHonest: Equatable {
  struct Act: Equatable {
    let host: String
    let url: String

    var word: String { "Open in \(host)" }
  }

  let title: String
  let detail: String?
  let act: Act?

  /// An app that could open, on a phone that cannot run it yet (§9 "About").
  /// Ruled 2026-11-12: kept. Item 273.
  static let cannotRunYet = "This app can't run here yet"

  /// AP-4 — an app's own honest screen: what its row says of opening it, or, when it could open, that this phone
  /// cannot run it yet (a build without the web host). An app has no hosted link.
  static func of(app: ArtifactViewRow, noun: String = "app") -> AppsHonest {
    guard case .refused(let why) = AppOpen.answer(app, noun: noun) else {
      return AppsHonest(title: cannotRunYet, detail: nil, act: nil)
    }
    return AppsHonest(title: why.title, detail: why.detail, act: nil)
  }

  /// AP-7d (2026-12-04) — a published page's own honest screen: its row's words, said of a page. A URL page whose link
  /// this build cannot read cannot open anywhere, and says so, never naming a link or a URL (DESIGN.md §8, §9).
  static func of(published row: ArtifactViewRow) -> AppsHonest {
    if row.kind == ArtifactViewRow.linkKind { return AppsHonest(title: unreadableLink, detail: nil, act: nil) }
    return of(app: row, noun: "page")
  }

  /// A URL page with no link this build can read.
  static let unreadableLink = "This page can't open here"

  static func of(_ app: IndexAppRow, sources: [IndexAppsSource], here: String) -> AppsHonest {
    let source = MadeAppFacts.source(of: app, in: sources)
    let desktop = MadeAppFacts.desktop(source, here: here)
    let why = MadeAppFacts.state(app, source: source, desktop: desktop).why
    var act: Act?
    if let host = MadeAppFacts.host(app.hostedUrl), let url = app.hostedUrl { act = Act(host: host, url: url) }
    return AppsHonest(title: why?.title ?? cannotRunYet, detail: why?.detail, act: act)
  }
}

/// About this app (§9).
struct AppsAbout: Equatable {
  let title: String
  /// "Made by ‹agent›"; nil when the catalog has no label for it.
  let madeBy: String?
  let project: String?
  /// "on ‹desktop›".
  let desktop: String
  let at: Int64
  /// Item 588 (2026-11-19), §9 "About": while it has no preview, why. Owed: "No preview yet — it's drawn the next
  /// time VibeField is open on ‹desktop›". Failed: "No preview — it couldn't be drawn. It's drawn again the next
  /// time the app opens on ‹desktop›". Otherwise: "No preview yet — it's drawn the first time the app opens". Nil
  /// once it has one.
  let noPreview: String?

  static func of(
    _ app: IndexAppRow, agent: String?, sources: [IndexAppsSource], projects: [String: String], here: String
  ) -> AppsAbout {
    let source = MadeAppFacts.source(of: app, in: sources)
    let inSentence = MadeAppFacts.desktopInSentence(source, here: here)
    return AppsAbout(
      title: app.title,
      madeBy: agent.map { "Made by \($0)" },
      project: app.projectKey.flatMap { projects[$0] },
      // item 588 (2026-11-19): an existing line's capital, found while adding the two new ones: a stand-in word,
      // mid-sentence, is lower-case
      desktop: "on \(inSentence)",
      at: MadeAppFacts.at(app),
      // AP-7d (2026-12-04): a URL page never has a preview (VibeField keeps no file of it), so it says no line
      noPreview: app.preview == nil && app.pageSource != .url
        ? noPreviewLine(app.previewState, desktop: inSentence) : nil)
  }

  /// AP-4 — About an app: no maker (its row names none), its desktop and the day it was published. AP-3 (2026-12-04):
  /// a published app's project when its row names one this phone has a name for, as a page's.
  static func of(app: ArtifactViewRow, projects: [String: String] = [:]) -> AppsAbout {
    AppsAbout(
      title: app.title, madeBy: nil, project: app.published?.projectKey.flatMap { projects[$0] },
      desktop: "on \(AppOpen.desktop(of: app))", at: app.publishedAt, noPreview: nil)
  }

  /// A4: the card's foot (The App Window's card): its project and its day, "Kyoto trip · Dec 1, 2026", or its day alone.
  var cardFoot: String { cardFoot() }

  func cardFoot(locale: Locale = .current, timeZone: TimeZone = .current) -> String {
    var style = Date.FormatStyle(locale: locale, timeZone: timeZone).month(.abbreviated).day().year()
    style.timeZone = timeZone
    let day = Date(timeIntervalSince1970: TimeInterval(at) / 1000).formatted(style)
    return [project, day].compactMap { $0 }.joined(separator: " · ")
  }

  /// Item 588 (2026-11-19): the line for an app with no preview, by its state, with `desktop` as a sentence names it.
  /// A word not heard says what no state says, so it never promises a drawing.
  static func noPreviewLine(_ state: MadeAppPreviewState?, desktop: String) -> String {
    switch state {
    case .owed: "No preview yet — it's drawn the next time VibeField is open on \(desktop)"
    case .failed: "No preview — it couldn't be drawn. It's drawn again the next time the app opens on \(desktop)"
    case .unknown, nil: "No preview yet — it's drawn the first time the app opens"
    }
  }
}

extension AppsShelfChrome {
  /// How far down the receded tab stands, so that `cardShowing` of it shows at the foot.
  static func cardOffset(screen: CGFloat) -> CGFloat { screen - cardShowing }
}
