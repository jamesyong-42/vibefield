import FieldMesh
import FieldProduct
import SwiftUI

// MA-5b-1 — the open app (DESIGN.md §8 "The open app"): the app's screen draws `AppOpenModel`'s phase as its face
// (`AppsOpenFace`), above the one glass row the honest screen already stands on. While it serves, the made app's own
// page fills the screen and its layout ends above the row (P3). Every state that is not a serving page keeps the honest
// screen, in §9's words. A build without the web host (a Release build without SP-4d's relay) never serves, so it draws
// the honest screen as before 5b.
// A4 (2026-12-03): the row is the ruled frame (`AppsAppScreen`): the name opens the app's card with Share at its head,
// the star stands after it, the bands take the page's own colours and a scroll down folds the row to a pill. The page
// reports its colours and its scroll here.
// Not yet, said: "Opening on ‹desktop›…" held over the page until its first paint; ⋯'s Versions and Open on ‹desktop›
// wait for their doors (`AppsFrameDoors`).
// AP-4 (2026-12-04): the frame holds a thing of either kind. An app opens here as a page does, from
// the address its row holds (`AppOpenModel.open(app:)`), and keeps its own store, keyed by its target as a page's is.

struct AppsOpenScreen: View {
  let thing: AppsThing
  let phase: AppOpenModel.Phase
  /// The row's own honest screen, as it stood before 5b.
  let honest: AppsHonest
  let about: AppsAbout
  let desktop: String
  /// Whether a tap opens the app itself here (`AppOpenModel.opensApps`, and never under `-vf-mock`).
  let opens: Bool
  /// The mesh this screen holds: the page's front makes its dials from it at each load (item 522).
  let mesh: MeshModel
  let onFall: (AppsPageFall) -> Void
  let onClose: () -> Void
  /// A4 — the star through the keep door, and the card's share, its maker line and its foot.
  var onStar: (@MainActor (Bool) async -> String?)?
  var makeShare: (@MainActor () -> AppsShareModel)?
  var agent: String?
  var foot: String = ""
  /// AP-4 — ⋯'s Versions for a published app.
  var makeVersions: (@MainActor () -> AppsVersionsModel)?

  @State private var reloads = 0
  @State private var colors = AppsPageColors()
  @State private var fold = AppsRowFold()

  var body: some View {
    let face = AppsOpenFace.of(phase, appKey: thing.id, row: honest, opens: opens)
    let reload: (() -> Void)? = face.isPage ? { reloads += 1 } : nil
    AppsAppScreen(
      thing: thing, honest: face.honest ?? honest, about: about, desktop: desktop, onClose: onClose, face: face,
      page: page(face), onReload: reload, onStar: onStar, makeShare: makeShare, agent: agent, foot: foot,
      colors: colors, folded: face.isPage && fold.folded, onUnfold: { fold.unfold() }, makeVersions: makeVersions)
  }

  private func page(_ face: AppsOpenFace) -> AnyView? {
    #if DEBUG || VF_WEB_RELAY
      guard case .page(let url, let policy) = face else { return nil }
      return AnyView(
        AppsWebPage(
          url: url, policy: policy, appId: thing.target.key, title: thing.title, mesh: mesh, reloads: reloads,
          onFall: onFall,
          onColors: { colors = $0 }, onScroll: { fold.scrolled(to: $0) }
        )
        .id(url))
    #else
      return nil
    #endif
  }
}
