import FieldProduct
import FieldWeb
import Foundation
import Testing

@testable import FieldHome

/// One app's row as `artifact.subscribe` sends it (`ArtifactView`), with the fields the shelf and icons slices join.
enum AppsLive {
  static let url = "https://desk.tail1234.ts.net:17180"

  static func row(
    _ id: String, at: Int64 = 100, origin: String = "desk", title: String? = nil, kept: Bool = false,
    online: Bool = true, openedAt: Int64? = nil, availability: String = "active", openable: Bool = true,
    url: String? = AppsLive.url, icon: JSONValue? = nil, isPublic: Bool = false, kind: String = "folder",
    published: JSONValue? = nil
  ) -> JSONValue {
    var fields: [String: JSONValue] = [
      "artifactId": .string(id),
      "artifactKey": .string("\(origin):\(id)"),
      "title": .string(title ?? id),
      "kind": .string(kind),
      "originDeviceId": .string(origin),
      "originDeviceName": .string(origin),
      "originBootId": .string("fieldd-boot"),
      "originOnline": .bool(online),
      "openable": .bool(openable),
      "advertisedAvailability": .string("active"),
      "availability": .string(availability),
      "availabilityAt": .int(at),
      "editable": .bool(false),
      "publishedAt": .int(at),
      "updatedAt": .int(at),
    ]
    if let url { fields["url"] = .string(url) }
    if kept { fields["kept"] = .bool(true) }
    if let openedAt { fields["openedAt"] = .int(openedAt) }
    if let icon { fields["icon"] = icon }
    if isPublic { fields["public"] = .bool(true) }
    if let published { fields["published"] = published }
    return .object(fields)
  }

  static func list(_ rows: [JSONValue]) -> JSONValue { .array(rows) }

  /// AP-7d — a page's target id for a test id: 64 lowercase hex, one per id (its desktop derives the real one).
  static func pageId(_ id: String) -> String {
    let hex = id.utf8.map { String(format: "%02x", $0) }.joined()
    return String((hex + String(repeating: "0", count: 64)).prefix(64))
  }

  /// AP-7d — the published facts of a thing its publish declared a page.
  static func pagePublished(
    _ id: String, by: String = "agent", projectKey: String? = nil, ink: Int64? = nil, pageId: String? = nil,
    provider: String? = nil
  ) -> JSONValue {
    var fields: [String: JSONValue] = [
      "version": .int(1), "versions": .int(1), "by": .string(by), "kind": .string("page"),
      "pageId": .string(pageId ?? Self.pageId(id)),
    ]
    if let provider { fields["provider"] = .string(provider) }
    if let projectKey { fields["projectKey"] = .string(projectKey) }
    if let ink { fields["ink"] = .int(ink) }
    return .object(fields)
  }

  /// AP-7d — a URL page its publish declared: a `link` row with its link and no URL.
  static func link(
    _ id: String, link: String = "https://example.com/post", at: Int64 = 100, origin: String = "desk",
    online: Bool = true, kept: Bool = false, openedAt: Int64? = nil, projectKey: String? = nil
  ) -> JSONValue {
    let made = row(
      id, at: at, origin: origin, kept: kept, online: online, openedAt: openedAt, url: nil, kind: "link",
      published: pagePublished(id, projectKey: projectKey))
    guard case .object(var fields) = made else { return made }
    fields["link"] = .string(link)
    return .object(fields)
  }
}

/// AP-3, AP-4 (2026-12-04) — the phone reads apps: `artifact.subscribe` through its
/// home beside the pages, the star and the opened mark by target, an app opened in the same frame from its row's
/// address, and every thing named by its `AppTarget`.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@MainActor
@Suite("AP-3, AP-4 — apps on the phone: the apps' door, the star and the open by target, the frame")
struct AppsLiveTests {
  /// A home that answers the pages' door, and the apps' as the test says: whole lists on `artifact.subscribe`, or a
  /// refusal.
  final class Home: ChatDoor {
    var calls: [(method: String, params: JSONValue?)] = []
    var watched: [String] = []
    var liveFrames: [@MainActor (JSONValue) -> Void] = []
    /// The first frame of `artifact.subscribe`, sent as the watch opens; nil sends none.
    var snapshot: JSONValue? = AppsLive.list([AppsLive.row("one", at: 100), AppsLive.row("two", at: 900)])
    var liveRefusal: FieldProductError?
    var markRefusal: FieldProductError?
    /// What `artifact.versions` answers.
    var versions: Result<JSONValue, FieldProductError> = .failure(
      FieldProductError(kind: "NOT_FOUND", message: "method not found", code: -32601))

    final class Watch: ChatWatch {
      func cancel() {}
    }

    func call(_ method: String, params: JSONValue?) async throws -> JSONValue {
      calls.append((method, params))
      switch method {
      case "index.apps.list": return AppsWire.page(["page"])
      case "artifact.mark":
        if let markRefusal { throw markRefusal }
        return .object([:])
      case "artifact.versions": return try versions.get()
      default: throw FieldProductError(kind: "NOT_FOUND", message: method)
      }
    }

    func watch(
      _ method: String, params: JSONValue?, onFrame: @escaping @MainActor (JSONValue) -> Void
    ) async throws -> any ChatWatch {
      watched.append(method)
      if method == "artifact.subscribe" {
        if let liveRefusal { throw liveRefusal }
        liveFrames.append(onFrame)
        if let snapshot { onFrame(snapshot) }
      }
      return Watch()
    }

    func marks() -> [JSONValue?] { calls.filter { $0.method == "artifact.mark" }.map(\.params) }

    func reader(spark: String, device: String?, whole: Bool, held: SparkTranscriptReading) -> any ChatThreadReader {
      ChatThreadTests.Reader(held)
    }
  }

  /// Until `done` holds, or two seconds.
  func settle(_ done: () -> Bool) async {
    for _ in 0..<200 where !done() {
      try? await Task.sleep(for: .milliseconds(10))
    }
  }

  private func titles(_ feed: AppsFeed) -> [String] { feed.reading.live.map(\.title) }

  // MARK: - The apps' door

  @Test("AP-3: the feed watches artifact.subscribe through its home and holds the whole list, newest first")
  func readsTheAppsDoor() async {
    let home = Home()
    let feed = AppsFeed()
    feed.attach(home, home: "desk")
    await settle { feed.reading.livePhase == .live && feed.reading.phase == .live }
    #expect(home.watched.contains("artifact.subscribe"))
    #expect(feed.reading.livePhase == .live)
    #expect(titles(feed) == ["two", "one"])
    let pages = feed.reading.apps.map(\.title)
    #expect(pages == ["page"], "the pages' door is read beside it, apart")
    // the next whole list replaces it; one this build cannot read leaves it standing
    home.liveFrames.first?(AppsLive.list([AppsLive.row("three", at: 50)]))
    #expect(titles(feed) == ["three"])
    home.liveFrames.first?(.object(["nope": .bool(true)]))
    #expect(titles(feed) == ["three"])
    home.liveFrames.first?(.array([.object(["title": .string("no id")]), AppsLive.row("four", at: 10)]))
    #expect(titles(feed) == ["four"], "a row this build cannot read costs that row, never the list")
  }

  @Test("AP-3: a home that does not offer the door to this phone is refused, one that fails is unavailable; pages stand")
  func refusedOrUnavailable() async {
    let refused = Home()
    refused.liveRefusal = FieldProductError(kind: "FORBIDDEN_SCOPE", message: "workspace.read")
    let feed = AppsFeed()
    feed.attach(refused, home: "desk")
    await settle { feed.reading.livePhase == .refused && feed.reading.phase == .live }
    #expect(feed.reading.livePhase == .refused)
    #expect(feed.reading.live.isEmpty)
    let pages = feed.reading.apps.count
    #expect(pages == 1)
    let failing = Home()
    failing.liveRefusal = FieldProductError(kind: "UNAVAILABLE", message: "down")
    let other = AppsFeed()
    other.attach(failing, home: "desk")
    await settle { other.reading.livePhase == .unavailable }
    #expect(other.reading.livePhase == .unavailable)
    let unknown = AppsFeed.refuses(FieldProductError(kind: "INTERNAL", message: "x", code: -32601))
    #expect(unknown, "a method the home does not know is a refusal")
    let detached = AppsFeed()
    detached.attach(nil, home: nil)
    #expect(detached.reading.livePhase == .off)
  }

  // MARK: - The star and the open, by target

  @Test("AP-3: an app's star is the mark door's target form; a page's keeps the fold key's")
  func starByTarget() async throws {
    let home = Home()
    let feed = AppsFeed()
    feed.attach(home, home: "desk")
    let app = try ArtifactViewRow(json: AppsLive.row("live-1"))
    let page = try IndexAppRow(json: AppsWire.row("page-1"))
    let tookApp = await feed.mark(.app(app), kept: true)
    #expect(tookApp == nil)
    let tookPage = await feed.mark(.page(page), kept: false)
    #expect(tookPage == nil)
    let marks = home.marks()
    let appMark = try #require(marks.first ?? nil)
    #expect(appMark["target"]?["kind"]?.stringValue == "app")
    #expect(appMark["target"]?["artifactId"]?.stringValue == "live-1")
    #expect(appMark["kept"]?.boolValue == true)
    #expect(appMark["foldKey"] == nil)
    let pageMark = try #require(marks.last ?? nil)
    #expect(pageMark["foldKey"]?.stringValue == "app:page-1")
    #expect(pageMark["kept"]?.boolValue == false)
    #expect(pageMark["target"] == nil)
  }

  @Test("AP-3: a home from before the target form cannot star an app, and says Favorites aren't ready yet")
  func starOnAnOlderHome() async throws {
    let home = Home()
    home.markRefusal = FieldProductError(kind: "INVALID_PARAMS", message: "foldKey")
    let feed = AppsFeed()
    feed.attach(home, home: "desk")
    let app = try ArtifactViewRow(json: AppsLive.row("live-1", title: "Kyoto map"))
    let words = await feed.mark(.app(app), kept: true)
    #expect(words == "Favorites aren't ready yet.")
    let page = try IndexAppRow(json: AppsWire.row("page-1"))
    let pageWords = await feed.mark(.page(page), kept: true)
    #expect(pageWords == "Couldn't add page-1 to Favorites.")
  }

  @Test("AP-3: an app the phone opened itself is recorded at the home, by target, opened: true")
  func openedIsRecorded() async throws {
    let home = Home()
    let feed = AppsFeed()
    feed.attach(home, home: "desk")
    await feed.opened(try ArtifactViewRow(json: AppsLive.row("live-1")))
    let mark = try #require(home.marks().first ?? nil)
    #expect(mark["target"]?["kind"]?.stringValue == "app")
    #expect(mark["target"]?["artifactId"]?.stringValue == "live-1")
    #expect(mark["opened"]?.boolValue == true)
    #expect(mark["kept"] == nil)
  }

  @Test("AP-3: AppTarget's wire form and its key, `app:<artifactId>` and `page:<appId>`")
  func appTarget() throws {
    let app = AppTarget.app(artifactId: "01ARZ")
    #expect(app.json == .object(["kind": .string("app"), "artifactId": .string("01ARZ")]))
    #expect(app.key == "app:01ARZ")
    #expect(app.shape == .app)
    let page = AppTarget.page(appId: "ab12")
    #expect(page.json == .object(["kind": .string("page"), "appId": .string("ab12")]))
    #expect(page.key == "page:ab12")
    let row = try IndexAppRow(json: AppsWire.row("p"))
    let thing = AppsThing.page(row)
    #expect(thing.id == "desk:p" && thing.openKey == "app:p" && thing.target == .page(appId: "p"))
    let live = AppsThing.app(try ArtifactViewRow(json: AppsLive.row("a1")))
    #expect(live.id == "app:a1" && live.openKey == "app:a1" && live.shape == .app)
  }

  // MARK: - The frame: an app opens from its row

  @Test("AP-4: an active app with a bound root opens at that address, held to its own origin; no artifact.open")
  func appOpensFromItsRow() throws {
    let model = AppOpenModel()
    model.opensApps = true
    let app = try ArtifactViewRow(json: AppsLive.row("live-1"))
    let served = model.open(app: app)
    #expect(served)
    guard case .serving(let key, let url, let policy) = model.phase else {
      Issue.record("not serving: \(model.phase)")
      return
    }
    #expect(key == "app:live-1")
    #expect(url.absoluteString == AppsLive.url)
    let origin = try #require(WebOrigin(claim: AppsLive.url))
    #expect(policy == WebNavigationPolicy(origin: origin, reach: []))
    let face = AppsOpenFace.of(model.phase, appKey: "app:live-1", row: AppsHonest.of(app: app), opens: true)
    #expect(face.isPage)
  }

  @Test("AP-4: an app that cannot open says why, in words, and a build without the web host never opens one")
  func appRefusals() throws {
    let model = AppOpenModel()
    model.opensApps = true
    let offline = try ArtifactViewRow(json: AppsLive.row("a", online: false))
    let openedOffline = model.open(app: offline)
    #expect(openedOffline == false)
    let cantReach = AppsHonest(title: "Can't reach desk", detail: "It isn't answering.", act: nil)
    #expect(model.phase == .refused(appKey: "app:a", honest: cantReach))
    let cases: [(String, String)] = [
      ("starting", "Starting on desk"),
      ("removing", "This app is being removed"),
      ("source-unavailable", "desk can't serve this app right now"),
      ("error", "desk couldn't start this app"),
      ("unknown", "Can't reach desk"),
      ("leaping", "Can't reach desk"),
    ]
    for (state, title) in cases {
      let app = try ArtifactViewRow(json: AppsLive.row("b", availability: state))
      guard case .refused(let why) = AppOpen.answer(app) else {
        Issue.record("\(state) opened")
        continue
      }
      #expect(why.title == title, "\(state)")
    }
    let unbound = try ArtifactViewRow(json: AppsLive.row("c", url: nil))
    #expect(AppOpen.answer(unbound) == .refused(AppOpen.cannotRun))
    let notRoot = try ArtifactViewRow(json: AppsLive.row("d", url: "https://desk.tail1234.ts.net:443/x"))
    #expect(notRoot.url == nil, "only a root claim is an app's address")
    let closed = try ArtifactViewRow(json: AppsLive.row("e", openable: false))
    #expect(AppOpen.answer(closed) == .refused(AppOpen.cannotRun))
    let shut = AppOpenModel()
    shut.opensApps = false
    let anyApp = try ArtifactViewRow(json: AppsLive.row("f"))
    let opened = shut.open(app: anyApp)
    #expect(opened == false)
    let cannot = AppsHonest(title: AppsHonest.cannotRunYet, detail: nil, act: nil)
    #expect(shut.phase == .refused(appKey: "app:f", honest: cannot))
  }

  @Test("AP-4: an app's own honest screen and its About: its desktop and its day, no maker, no project")
  func honestAndAbout() throws {
    let app = try ArtifactViewRow(json: AppsLive.row("a", at: 1_796_290_200_000, origin: "studio", title: "Kyoto map"))
    #expect(AppsHonest.of(app: app) == AppsHonest(title: AppsHonest.cannotRunYet, detail: nil, act: nil))
    let away = try ArtifactViewRow(json: AppsLive.row("b", online: false))
    #expect(AppsHonest.of(app: away).title == "Can't reach desk")
    let about = AppsAbout.of(app: app)
    #expect(about.title == "Kyoto map")
    #expect(about.madeBy == nil && about.project == nil && about.noPreview == nil)
    #expect(about.desktop == "on studio")
    #expect(about.at == 1_796_290_200_000)
    // AP-3: a published app's project, when this phone has a name for it
    let made = try ArtifactViewRow(
      json: AppsLive.row(
        "c", published: .object([
          "version": .int(1), "versions": .int(1), "by": .string("agent"), "projectKey": .string("p-k"),
        ])))
    let named = AppsAbout.of(app: made, projects: ["p-k": "Kyoto trip"])
    #expect(named.project == "Kyoto trip")
    let unnamed = AppsAbout.of(app: made, projects: [:])
    #expect(unnamed.project == nil)
  }

  @Test("AP-4: a page that falls while it serves is refused under its own key, with its hosted link")
  func pageFallsByThing() throws {
    let model = AppOpenModel()
    model.opensApps = true
    let app = try ArtifactViewRow(json: AppsLive.row("a"))
    model.open(app: app)
    model.pageFell(.app(app), .ended, desktop: "desk")
    guard case .refused(let key, let honest) = model.phase else {
      Issue.record("not refused: \(model.phase)")
      return
    }
    #expect(key == "app:a")
    #expect(honest.act == nil)
  }

  // MARK: - The live dot and Versions (AP-3, AP-4)

  @Test("AP-3: the live dot marks a live server from its own row: green while it serves, the quiet mark while away")
  func liveDot() throws {
    let live = try ArtifactViewRow(json: AppsLive.row("a", kind: "proxy"))
    #expect(AppsLiveDot.of(live) == .live)
    let away = try ArtifactViewRow(json: AppsLive.row("b", online: false, kind: "proxy"))
    #expect(AppsLiveDot.of(away) == .asleep)
    let offline = try ArtifactViewRow(json: AppsLive.row("c", availability: "offline", kind: "proxy"))
    #expect(AppsLiveDot.of(offline) == .asleep)
    for state in ["starting", "removing", "source-unavailable", "error", "unknown"] {
      let app = try ArtifactViewRow(json: AppsLive.row("d", availability: state, kind: "proxy"))
      #expect(AppsLiveDot.of(app) == nil, "\(state)")
    }
    // the Mac's rule: a served folder, or a published app, is there whenever its desktop is, and wears no dot
    let folder = try ArtifactViewRow(json: AppsLive.row("e"))
    #expect(AppsLiveDot.of(folder) == nil)
    let published = try ArtifactViewRow(
      json: AppsLive.row(
        "f", online: false,
        published: .object(["version": .int(1), "versions": .int(1), "by": .string("agent")])))
    #expect(AppsLiveDot.of(published) == nil)
    // §9: a serving app's dot is said "Serving", never "Live"; the asleep mark says nothing
    let both = AppsMarkWords.spoken(live, isPublic: true)
    #expect(both == "Serving, Public")
    let quiet = AppsMarkWords.spoken(away, isPublic: false)
    #expect(quiet == "")
    let shared = AppsMarkWords.spoken(offline, isPublic: true)
    #expect(shared == "Public")
  }

  private static func publishedRow() throws -> ArtifactViewRow {
    guard case .object(var fields) = AppsLive.row("pub-1", origin: "studio") else { throw CancellationError() }
    fields["published"] = .object(["version": .int(2), "versions": .int(2), "by": .string("agent")])
    return try ArtifactViewRow(json: .object(fields))
  }

  @Test("AP-4: Versions asks the app's own desktop through the home and shows every kept version, the one on show")
  func versionsRead() async throws {
    let home = Home()
    let version: (Int64, Int64) -> JSONValue = { number, at in
      .object([
        "version": .int(number), "digest": .string(String(repeating: "a", count: 64)), "files": .int(12),
        "bytes": .int(482_113), "publishedAt": .int(at), "by": .string("agent"),
      ])
    }
    home.versions = .success(
      .object([
        "artifactId": .string("pub-1"), "current": .int(2),
        "versions": .array([version(2, 1_796_340_000_000), version(1, 1_796_330_000_000)]),
      ]))
    let model = AppsVersionsModel(door: home, app: try Self.publishedRow())
    #expect(model.card == .reading)
    await model.read()
    guard case .shown(let current, let versions) = model.card else {
      Issue.record("not shown: \(model.card)")
      return
    }
    #expect(current == 2)
    let numbers = versions.map(\.version)
    #expect(numbers == [2, 1])
    let asked = try #require(home.calls.first { $0.method == "artifact.versions" }?.params)
    #expect(asked["artifactId"]?.stringValue == "pub-1")
    #expect(asked["device"]?.stringValue == "studio")
  }

  @Test("AP-4: Versions on a home from before the door, on an app no longer published, and with no answer")
  func versionsHonest() async throws {
    let app = try Self.publishedRow()
    let older = Home()
    let notYet = AppsVersionsModel(door: older, app: app)
    await notYet.read()
    #expect(notYet.card == .notYet)
    let gone = Home()
    gone.versions = .failure(FieldProductError(kind: "NOT_FOUND", message: "not published", code: -32004))
    let none = AppsVersionsModel(door: gone, app: app)
    await none.read()
    #expect(none.card == .gone)
    let down = Home()
    down.versions = .failure(FieldProductError(kind: "UNAVAILABLE", message: "asleep"))
    let unreachable = AppsVersionsModel(door: down, app: app)
    await unreachable.read()
    #expect(unreachable.card == .unreachable)
    let noDoor = AppsVersionsModel(door: nil, app: app)
    await noDoor.read()
    #expect(noDoor.card == .unreachable)
  }

  @Test("AP-4: a version's line, its day, who published it, its files and its size; ⋯ holds Versions when offered")
  func versionsWords() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try #require(TimeZone(identifier: "UTC"))
    let locale = Locale(identifier: "en_US")
    let now = Date(timeIntervalSince1970: 1_796_299_200)  // 2026-12-03 12:00 UTC
    let row = try AppVersionRow(
      json: .object([
        "version": .int(2), "digest": .string(String(repeating: "b", count: 64)), "files": .int(12),
        "bytes": .int(482_113), "publishedAt": .int(1_796_290_200_000), "by": .string("agent"),
      ]))
    let line = AppsVersionsWords.line(row, now: now, calendar: calendar, locale: locale)
    #expect(line == "Today · by an agent · 12 files · 482 kB")
    #expect(AppsVersionsWords.by("person") == "by you")
    #expect(AppsVersionsWords.by("robot") == nil)
    #expect(AppsVersionsWords.version(3) == "Version 3")
    let verbs = AppsFrameVerb.of(page: true, versions: true, openOn: nil, hosted: nil)
    #expect(verbs == [.reload, .versions, .about])
  }
}
