import FieldProduct
import Foundation
import Observation

// MA-6c — the phone's reading of the apps doors through its home: `index.apps.list {scope: "mesh"}`, every page, the
// pings of `index.apps.subscribe`, and the project names of `project.list`. The door has folded already, so a row seen
// on two pages counts once and nothing else is done to it. The phone calls no `artifact.open` before MA-5.
// MA-3h (K4, 2026-11-13): its one act is the keep, `artifact.mark` through the home (`mark`).
// AP-3 (2026-12-04): it reads apps too. `artifact.subscribe` through the home (`workspace.read`, which the
// phone's grant holds; a whole list per frame, at the stream floor) is the apps' door, as `index.apps.*` is the pages'.
// The two are read side by side and stand apart: a home that cannot answer one still shows the other. The star takes
// either kind (`artifact.mark {target, kept}` for an app), and an app the phone opens itself is recorded as opened
// (`artifact.mark {target, opened: true}`), since no `artifact.open` passes the home for it.

@MainActor
@Observable
final class AppsFeed {
  /// Where the reading stands. Nothing is a blank (MA-L10): a library still reading and a home that does not answer
  /// each say so.
  enum Phase: Equatable {
    case waiting
    case live
    /// The answering desktop's library has not been read yet (`library-reading`), never an empty shelf.
    case reading(device: String?)
    /// No home answers.
    case off
    /// The home answered something this build cannot read, or could not answer.
    case unavailable
  }

  /// Where the apps' reading stands (`artifact.subscribe`), apart from the pages'.
  enum LivePhase: Equatable {
    case waiting
    case live
    /// No home answers.
    case off
    /// The home does not offer the door to this phone (a build from before it, or a grant without it): no apps, said
    /// nowhere as an empty shelf.
    case refused
    /// The home could not answer.
    case unavailable
  }

  struct Reading: Equatable {
    var phase: Phase = .waiting
    var home: String?
    /// The pages (`index.apps.*`, every row a page: AP-D1 of Apps and Pages).
    var apps: [IndexAppRow] = []
    /// The apps (`artifact.subscribe`), the home's newest whole list.
    var live: [ArtifactViewRow] = []
    var livePhase: LivePhase = .waiting
    var sources: [IndexAppsSource] = []
    var clipped = false
    /// Project names by key.
    var projects: [String: String] = [:]
    /// The door's answer to typed words, and the words it answers.
    var matches: [IndexAppRow] = []
    var matchWords = ""
  }

  /// One page: `INDEX_TAILNET_LIMITS.MAX_ROWS`, so the door has no reason to say `clipped`.
  static let pageLimit = 100
  /// The pages one reading walks at most: the phone's own bound, a thousand apps over a radio, against the desk's 41 per
  /// desktop. A walk it stops is said (`clipped`).
  static let maxPages = 10
  /// `IndexAppsParams`' `q`: longer words are never asked.
  static let maxQuery = 512
  /// `project.list`'s one page, the desk's (`PROJECT_DOORS.PAGE_MAX_LIMIT`).
  static let projectsLimit = 500

  private(set) var reading = Reading()

  @ObservationIgnored private var door: (any ChatDoor)?
  @ObservationIgnored private var watch: (any ChatWatch)?
  @ObservationIgnored private var liveWatch: (any ChatWatch)?
  @ObservationIgnored private var attached = false
  /// The newest door: a watch opened for an older one is let go.
  @ObservationIgnored private var epoch = 0
  /// The newest reading: an older one's walk stops, and lands nothing.
  @ObservationIgnored private var readings = 0
  /// The newest ask of typed words: an older one lands nothing.
  @ObservationIgnored private var asks = 0

  /// The home's door, handed over when it changes or the app comes forward (nil: no home answers). The apps a home
  /// already showed stand until another home's replace them.
  func attach(_ door: (any ChatDoor)?, home: String?) {
    if attached, door === self.door, home == reading.home { return }
    attached = true
    watch?.cancel()
    watch = nil
    liveWatch?.cancel()
    liveWatch = nil
    self.door = door
    epoch += 1
    readings += 1
    asks += 1
    var next = reading
    if next.home != home {
      next = Reading()
      next.home = home
    }
    next.phase = door == nil ? .off : next.apps.isEmpty ? .waiting : next.phase
    next.livePhase = door == nil ? .off : next.live.isEmpty ? .waiting : next.livePhase
    publish(next)
    guard let door else { return }
    // the pings are asked before the first page, so a change after that page was read pings
    watchPings(door, epoch: epoch)
    watchLive(door, epoch: epoch)
    read()
  }

  /// Typed words, asked of the door's titles; none clears the answer without asking.
  func ask(_ words: String) async {
    asks += 1
    let asked = asks
    guard !words.isEmpty, words.utf16.count <= Self.maxQuery, let door else {
      answer([], words: words)
      return
    }
    let params: JSONValue = .object([
      "scope": .string("mesh"), "limit": .int(Int64(Self.pageLimit)), "q": .string(words),
    ])
    let page = try? IndexAppsResult(json: try await door.call("index.apps.list", params: params))
    guard asked == asks else { return }
    answer(page?.rows ?? [], words: words)
  }

  /// Keeps an app, or stops keeping it, through the home: `artifact.mark {foldKey, kept}`, sent once. The home's write
  /// moves its fold, whose ping reads the shelf again, so the Kept group fills from the door's next page and nothing is
  /// written here. Nil when the home took it; otherwise what to say.
  func mark(_ app: IndexAppRow, kept: Bool) async -> String? {
    await mark(.page(app), kept: kept)
  }

  /// AP-3 — the star on a thing of either kind. A page keeps the door's first form, `{foldKey,
  /// kept}`, which every home answers; an app is named by its target, `{target: {kind: "app", artifactId}, kept}`, the
  /// door's second form, and the home sends the whole list again with the app's `kept` moved.
  /// AP-7d (2026-12-04): a published page is named by its target too, `{kind: "page", appId: pageId}`; one whose id
  /// this build could not read cannot be named, and the star says it did not take.
  func mark(_ thing: AppsThing, kept: Bool) async -> String? {
    let params: JSONValue
    switch (thing, thing.target) {
    case (.page(let page), _): params = .object(["foldKey": .string(page.foldKey), "kept": .bool(kept)])
    case (.app, let target?), (.published, let target?): params = .object(["target": target.json, "kept": .bool(kept)])
    case (.app, nil), (.published, nil):
      return AppsKeepWords.failed(nil, kept: kept, title: thing.title, shape: thing.shape)
    }
    guard let door else { return AppsKeepWords.failed(nil, kept: kept, title: thing.title, shape: thing.shape) }
    do {
      _ = try await door.call("artifact.mark", params: params)
      return nil
    } catch {
      return AppsKeepWords.failed(error, kept: kept, title: thing.title, shape: thing.shape)
    }
  }

  /// AP-3 — the phone opened an app itself, from its row's address: the home records the open
  /// (`artifact.mark {target, opened: true}`, contracts' `appOpenedMark`), so Recent holds it on every device. Sent
  /// once; a home that does not take it costs Recent that open and nothing else, and the phone's own ledger still holds
  /// it. A page needs nothing: its `artifact.open` is recorded at the home.
  func opened(_ app: ArtifactViewRow) async {
    await opened(.app(app))
  }

  /// AP-7d (2026-12-04) — the same for anything the phone opens itself, with no `artifact.open` passing the home: an
  /// app or a published page from its row's address, and a URL page in Safari, History's (`{kind: "page", appId}`)
  /// included. A thing with no target is not recorded. A History page that opens in the frame needs nothing.
  func opened(_ thing: AppsThing) async {
    guard let door, let target = thing.target else { return }
    let params: JSONValue = .object(["target": target.json, "opened": .bool(true)])
    _ = try? await door.call("artifact.mark", params: params)
  }

  private func answer(_ rows: [IndexAppRow], words: String) {
    var next = reading
    next.matches = rows
    next.matchWords = words
    publish(next)
  }

  private func publish(_ next: Reading) {
    if next != reading { reading = next }
  }

  /// AP-3 — the apps, whole lists as the home sends them. A frame this build cannot read leaves the last list standing;
  /// a door that refuses this phone says so (`refused`), and one that fails is `unavailable` until the next attach.
  private func watchLive(_ door: any ChatDoor, epoch: Int) {
    Task { @MainActor [weak self] in
      let frame: @MainActor (JSONValue) -> Void = { [weak self] value in
        guard let self, epoch == self.epoch, let list = try? ArtifactViewList(json: value) else { return }
        var next = self.reading
        next.live = Self.newestFirst(list.rows)
        next.livePhase = .live
        self.publish(next)
      }
      do {
        let watch = try await door.watch("artifact.subscribe", params: .object([:]), onFrame: frame)
        guard let self, epoch == self.epoch else {
          watch.cancel()
          return
        }
        self.liveWatch = watch
      } catch {
        guard let self, epoch == self.epoch else { return }
        var next = self.reading
        next.livePhase = Self.refuses(error) ? .refused : .unavailable
        self.publish(next)
      }
    }
  }

  /// A door that does not offer `artifact.subscribe` to this phone: one it does not know, or a grant without its
  /// scope. Anything else is a door that could not answer.
  nonisolated static func refuses(_ error: any Error) -> Bool {
    guard let refusal = error as? FieldProductError else { return false }
    return refusal.code == -32601 || ["NOT_FOUND", "METHOD_NOT_FOUND", "FORBIDDEN_SCOPE", "UNAUTHORIZED"].contains(
      refusal.kind)
  }

  /// The apps newest first by when they were published, the home's order breaking a tie.
  nonisolated static func newestFirst(_ rows: [ArtifactViewRow]) -> [ArtifactViewRow] {
    var seen = Set<String>()
    return rows.filter { seen.insert($0.artifactId).inserted }.enumerated().sorted { first, second in
      let (a, b) = (first.element.publishedAt, second.element.publishedAt)
      return a != b ? a > b : first.offset < second.offset
    }.map(\.element)
  }

  /// Each ping reads the shelf again (the door's rows are always empty). The stream's opening frame counts as one: a
  /// reading it overtakes stops at its next page.
  private func watchPings(_ door: any ChatDoor, epoch: Int) {
    Task { @MainActor [weak self] in
      let frame: @MainActor (JSONValue) -> Void = { [weak self] _ in
        guard let self, epoch == self.epoch else { return }
        self.read()
      }
      let params: JSONValue = .object(["scope": .string("mesh")])
      guard let watch = try? await door.watch("index.apps.subscribe", params: params, onFrame: frame) else { return }
      guard let self, epoch == self.epoch else {
        watch.cancel()
        return
      }
      self.watch = watch
    }
  }

  private func read() {
    guard let door else { return }
    readings += 1
    let asked = readings
    Task { @MainActor [weak self] in
      guard let self else { return }
      let outcome = await self.walk(door, asked: asked)
      guard asked == self.readings else { return }
      let names = await Self.projectNames(door)
      guard asked == self.readings else { return }
      self.land(outcome, names: names)
    }
  }

  private enum Outcome {
    case read(apps: [IndexAppRow], sources: [IndexAppsSource], clipped: Bool)
    case libraryReading(device: String?)
    case unavailable
  }

  /// Every page by its cursor, at most `maxPages`, stopping as soon as a newer reading overtakes this one.
  private func walk(_ door: any ChatDoor, asked: Int) async -> Outcome {
    var apps: [IndexAppRow] = []
    var seen = Set<String>()
    var sources: [IndexAppsSource] = []
    var cursor: String?
    do {
      for _ in 0..<Self.maxPages {
        guard asked == readings else { break }
        var params: [String: JSONValue] = ["scope": .string("mesh"), "limit": .int(Int64(Self.pageLimit))]
        if let cursor { params["cursor"] = .string(cursor) }
        let page = try IndexAppsResult(json: try await door.call("index.apps.list", params: .object(params)))
        apps.append(contentsOf: page.rows.filter { seen.insert($0.appKey).inserted })
        sources = page.sources
        cursor = page.cursor
        if cursor == nil { break }
      }
    } catch let refusal as FieldProductError {
      if let reading = MadeAppRefusal(details: refusal.details), reading.state == .reading {
        return .libraryReading(device: reading.device)
      }
      return .unavailable
    } catch {
      return .unavailable
    }
    return .read(apps: apps, sources: sources, clipped: cursor != nil)
  }

  private static func projectNames(_ door: any ChatDoor) async -> [String: String] {
    let params = ProjectListParams(limit: projectsLimit).json
    guard let page = try? ProjectListResult(json: try await door.call("project.list", params: params)) else {
      return [:]
    }
    return Dictionary(page.rows.map { ($0.key, $0.name) }, uniquingKeysWith: { first, _ in first })
  }

  private func land(_ outcome: Outcome, names: [String: String]) {
    var next = reading
    switch outcome {
    case .read(let apps, let sources, let clipped):
      next.phase = .live
      next.apps = apps
      next.sources = sources
      next.clipped = clipped
      next.projects = names
    case .libraryReading(let device):
      next.phase = .reading(device: device)
    case .unavailable:
      next.phase = .unavailable
    }
    publish(next)
  }
}
