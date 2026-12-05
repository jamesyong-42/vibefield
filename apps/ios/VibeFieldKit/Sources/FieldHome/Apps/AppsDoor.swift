import CoreGraphics
import Foundation

// MA-6d — the door to the phone's Apps as values (DESIGN.md §8 "The phone's Apps": the door MA-D7 A, the cues MA-D8 A):
// the pull, the first peek, what is new and what has been seen, and the drop.

/// The pull down from the top of a root tab.
enum AppsPull {
  enum Stage: Equatable {
    case resting, pulling, armed
  }

  /// Where the pull commits: a light haptic ticks, and letting go opens the shelf.
  static let commit: CGFloat = 132
  /// Past `commit` the tab follows at this share of the finger's travel: a linear factor, not a curve.
  static let rubber: CGFloat = 1.0 / 3.0
  /// The drag begins once it has travelled this far down, more than `startRatio` times as far as across.
  static let startTravel: CGFloat = 12
  static let startRatio: CGFloat = 2
  /// The Recent icons pour out of the island at this size, toward a row this far apart.
  static let pourIcon: CGFloat = 36
  static let pourGap: CGFloat = 50

  static func stage(_ drag: CGFloat) -> Stage {
    if drag <= 0 { return .resting }
    return drag < commit ? .pulling : .armed
  }

  /// How far the tab stands for a finger `drag` down.
  static func offset(_ drag: CGFloat) -> CGFloat {
    if drag <= 0 { return 0 }
    return drag <= commit ? drag : commit + (drag - commit) * rubber
  }

  /// The line under the icons; nil at rest.
  static func words(_ drag: CGFloat) -> String? {
    switch stage(drag) {
    case .resting: nil
    case .pulling: "Pull down for your apps"
    case .armed: "Release for your apps"
    }
  }

  /// Whether the pull crossed the commit going down: the haptic's one tick.
  static func ticks(from old: CGFloat, to new: CGFloat) -> Bool { old < commit && new >= commit }

  static func opens(releasedAt drag: CGFloat) -> Bool { drag >= commit }

  /// What a drag starts on (item 348).
  enum Ground: Equatable {
    /// Field's swarm: any start but one the swarm has taken (a finger on a bubble, a hold that opened).
    case swarm(taken: Bool)
    /// Another Godview view, which scrolls or scrubs under the row: the Stories row's band, down to its reserve.
    case band(reserve: CGFloat)
    /// History's or Chat's root: while its list stands at its top.
    case list(atTop: Bool)
  }

  /// Whether a drag is the door's: it starts below the status bar (above it is the system's), on ground that gives
  /// it, and has gone far enough down.
  static func begins(start: CGPoint, translation: CGSize, safeTop: CGFloat, ground: Ground) -> Bool {
    guard start.y >= safeTop else { return false }
    switch ground {
    case .swarm(let taken): if taken { return false }
    case .band(let reserve): if start.y > reserve { return false }
    case .list(let atTop): if !atTop { return false }
    }
    return translation.height >= startTravel && translation.height > startRatio * abs(translation.width)
  }

  /// How far along the pull is, 0 at rest to 1 at the commit.
  static func progress(_ drag: CGFloat) -> CGFloat { min(1, max(0, drag) / commit) }

  /// The one card the three tabs and their bar stand in (item 348): the whole screen, drawn smaller and lower, never
  /// laid out again. Whole at rest, at the foot while the shelf is open, and on its way from the one to the other
  /// while it is pulled.
  struct Card: Equatable {
    /// About the screen's top.
    var scale: CGFloat
    /// Its top, from the screen's.
    var offset: CGFloat
    /// Its top corners.
    var radius: CGFloat
    /// How much of its shadow and its grabber shows, 0 to 1.
    var shade: Double

    /// Whole: the screen as it is.
    static let rest = Card(scale: 1, offset: 0, radius: 0, shade: 0)

    /// At the foot, `cardShowing` of it above the home indicator's inset. `bounds` is the pages' height, the safe
    /// area's.
    static func receded(bounds: CGFloat, safeTop: CGFloat) -> Card {
      Card(
        scale: AppsShelfChrome.cardScale, offset: max(0, safeTop) + AppsShelfChrome.cardOffset(screen: bounds),
        radius: AppsShelfChrome.cardRadius, shade: 1)
    }

    /// Pulled `drag` down: its top follows the finger while it shrinks and rounds toward the receded card, whose
    /// scale and corners it has at the commit.
    static func pulled(_ drag: CGFloat) -> Card {
      guard drag > 0 else { return rest }
      let p = AppsPull.progress(drag)
      return Card(
        scale: 1 - (1 - AppsShelfChrome.cardScale) * p, offset: AppsPull.offset(drag),
        radius: AppsShelfChrome.cardRadius * p, shade: Double(p))
    }

    /// The first peek: the card as at the commit, `AppsPeek.offset` down.
    static let peek = Card(
      scale: AppsShelfChrome.cardScale, offset: AppsPeek.offset, radius: AppsShelfChrome.cardRadius, shade: 1)

    static func standing(open: Bool, peeking: Bool, drag: CGFloat, bounds: CGFloat, safeTop: CGFloat) -> Card {
      if open { return receded(bounds: bounds, safeTop: safeTop) }
      if peeking { return peek }
      return pulled(drag)
    }
  }

  /// Where the `index`th of `count` icons lands, from the row's centre.
  static func pourX(index: Int, count: Int) -> CGFloat {
    (CGFloat(index) - CGFloat(count - 1) / 2) * pourGap
  }
}

/// The one first peek.
enum AppsPeek {
  static let offset: CGFloat = 136
  static let lasts: Double = 1.8
  static let words = "Pull down anytime for your apps"
}

/// What is new and what has been seen, by fold key: the account's, kept on the phone and cleared at sign-out.
struct AppsCues: Equatable, Codable {
  /// Every app this account's phone has read. An app that leaves and comes back is not news.
  private(set) var known: Set<String> = []
  private(set) var unseen: Set<String> = []
  private(set) var primed = false
  private(set) var peeked = false
  /// What this account opened on this phone, newest first. Absent from a ledger written before MA-6e.
  private var openedKeys: [String]?
  /// Absent from a ledger written before MA-6e.
  private var unopenedKeys: Set<String>?
  /// AP-8 (2026-12-05): whether the ledger has heard the apps' door, whose things (the apps and the published pages,
  /// by open key) join History's pages in the news. Absent from a ledger written before AP-8, which read History's
  /// alone, and false while the apps' door has not answered yet: the first time it is heard is no news, as a first
  /// reading is.
  private var heardOthers: Bool?

  /// Apps that arrived as news and have not been opened on this phone: §8's cyan mark. The first reading is no news.
  var unopened: Set<String> { unopenedKeys ?? [] }

  /// How many opens the ledger holds. A3 (2026-12-03, AP-D8 (a)): Recent holds a row of four apps and a row of six
  /// pages, favorites left out, so the ledger keeps sixteen. *(Until A3: four, §8's "the four Recent icons", which
  /// search's strip still shows.)*
  static let openedCap = 16

  /// Newest first.
  var opened: [String] { openedKeys ?? [] }

  /// Search's dot: an app you have not seen waits.
  var dot: Bool { !unseen.isEmpty }

  /// One reading: the keys that are new. The first reading is no news.
  /// AP-8 (2026-12-05): History's pages by fold key, and `others`, the apps' door's things by open key, or nil while
  /// that door has not answered (then its things are not read at all). The first time the apps' door is heard is no
  /// news either, so a ledger from before AP-8, or one primed before that door answered, drops nothing for what the
  /// phone already holds.
  mutating func read(_ foldKeys: [String], others: [String]? = nil) -> [String] {
    let keys = foldKeys + (others ?? [])
    let current = Set(keys)
    guard primed else {
      primed = true
      known = current
      heardOthers = others != nil
      return []
    }
    if let others, heardOthers != true {
      heardOthers = true
      known.formUnion(others)
    }
    var said = Set<String>()
    let news = keys.filter { !known.contains($0) && said.insert($0).inserted }
    known.formUnion(current)
    unseen.formUnion(news)
    unseen.formIntersection(current)
    unopenedKeys = unopened.union(news).intersection(current)
    return news
  }

  /// Shown on the open shelf, or opened. Glimpsed in the sheet's Recent row is not seen (DESIGN.md §8).
  mutating func seen(_ foldKeys: [String]) {
    unseen.subtract(foldKeys)
  }

  /// An app opened on this phone. It heads the ledger, once, and an open is also a seeing.
  mutating func open(_ foldKey: String) {
    let others = opened.filter { $0 != foldKey }
    openedKeys = Array(([foldKey] + others).prefix(Self.openedCap))
    unseen.remove(foldKey)
    unopenedKeys = unopened.subtracting([foldKey])
  }

  /// Whether the first peek is due now; true once per account per phone, when the first app has reached it.
  mutating func takePeek() -> Bool {
    guard !peeked, !known.isEmpty else { return false }
    peeked = true
    return true
  }
}

/// The ledger on this phone, one per account.
struct AppsCuesStore {
  let defaults: UserDefaults

  private static func key(_ account: String) -> String { "vibefield.apps.cues.\(account)" }

  func load(account: String) -> AppsCues {
    guard let data = defaults.data(forKey: Self.key(account)),
      let cues = try? JSONDecoder().decode(AppsCues.self, from: data)
    else { return AppsCues() }
    return cues
  }

  func save(_ cues: AppsCues, account: String) {
    guard let data = try? JSONEncoder().encode(cues) else { return }
    defaults.set(data, forKey: Self.key(account))
  }

  func clear(account: String) {
    defaults.removeObject(forKey: Self.key(account))
  }
}

/// The capsule that falls out of the island.
/// AP-8 (2026-12-05; AT-D5 (a)): a page drops as a page, **New page** with its small card, and an app as an app; a burst
/// counts each kind.
struct AppsDrop: Equatable {
  enum Say: Equatable {
    case one(title: String, shape: AppsShape)
    case burst(apps: Int, pages: Int)
  }

  let say: Say
  /// The thing that dropped, by its open key (`AppsThing.openKey`); nil for a burst.
  let openKey: String?
  let until: Date

  static let lasts: TimeInterval = 4
  static let width: CGFloat = 316
  static let height: CGFloat = 60
  static let radius: CGFloat = 30
  static let icon: CGFloat = 40
  /// Its top under the island's foot. Whether that is each phone's own island is open, still to pick (DESIGN.md §8).
  static let underIsland: CGFloat = 4
  /// §6's island curve: out of the island, and back into it.
  static let falls: Double = 0.56
  static let rises: Double = 0.36

  var head: String {
    switch say {
    case .one(_, .app): "New app"
    case .one(_, .page): "New page"
    // Ruled 2026-11-12: kept. Item 273. AP-8: a burst of pages alone says pages, and one of both says both
    // (‹to pick›, DESIGN.md §8).
    case .burst(let apps, 0): "\(apps) new apps"
    case .burst(0, let pages): "\(pages) new pages"
    case .burst(let apps, let pages): "\(apps + pages) new apps and pages"
    }
  }

  var name: String? {
    switch say {
    case .one(let title, _): title
    case .burst: nil
    }
  }

  /// How many of each kind it says.
  fileprivate var counts: (apps: Int, pages: Int) {
    switch say {
    case .one(_, .app): (1, 0)
    case .one(_, .page): (0, 1)
    case .burst(let apps, let pages): (apps, pages)
    }
  }
}

/// One drop at a time; a burst within its stand becomes one drop that counts them.
struct AppsDrops: Equatable {
  struct Arrival: Equatable {
    /// Its open key (`AppsThing.openKey`): a History page's fold key, an app's or a published page's target key.
    let openKey: String
    let title: String
    let shape: AppsShape
  }

  private(set) var showing: AppsDrop?

  /// `blocked`: search open, the account menu open, or an app open. A drop is not shown then.
  mutating func arrive(_ arrivals: [Arrival], at now: Date, blocked: Bool) {
    guard !blocked, let first = arrivals.first else { return }
    expire(at: now)
    let until = now.addingTimeInterval(AppsDrop.lasts)
    let standing: (apps: Int, pages: Int) = showing?.counts ?? (0, 0)
    if standing.apps + standing.pages == 0, arrivals.count == 1 {
      showing = AppsDrop(say: .one(title: first.title, shape: first.shape), openKey: first.openKey, until: until)
    } else {
      let pages = arrivals.filter { $0.shape == .page }.count
      showing = AppsDrop(
        say: .burst(apps: standing.apps + arrivals.count - pages, pages: standing.pages + pages), openKey: nil,
        until: until)
    }
  }

  mutating func expire(at now: Date) {
    if let showing, showing.until <= now { self.showing = nil }
  }

  mutating func dismiss() {
    showing = nil
  }
}

/// Search's dot on its circle.
enum AppsDot {
  /// Its top right stands this far in from the circle's.
  static let inset: CGFloat = 12
  /// Ringed in the bar's glass.
  static let ring: CGFloat = 2
}
