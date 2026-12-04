import FieldDesign
import FieldProduct
import SwiftUI
import UIKit

// AP-3 (2026-12-04; AP-D2 (a) of Apps and Pages) — an app's icon on the phone: the picture its
// origin drew of its deal, fetched from under the app's own listener (`AppsDealtPicture`) and drawn whole, since its
// pixels are already cut to the squircle; until it stands (not dealt, not drawn, no bound URL, or not fetched yet), §2.9's
// fallback squircle with its title's initial. An app has no project, so its fallback wears no project's ink. Nothing of
// it has been seen on a device.

struct AppsAppIcon: View {
  let app: ArtifactViewRow
  let side: CGFloat

  @Environment(\.colorScheme) private var scheme
  @Environment(\.displayScale) private var scale
  @Environment(\.appsIconSource) private var source
  @State private var dealt: UIImage?

  private var picture: AppsDealtPicture? { AppsDealtPicture.of(app, pixels: Double(side * scale)) }
  private var held: Data? { picture.flatMap { source?.previews.images[$0.key] } }

  var body: some View {
    let paint = AppIcon.paint(ink: nil, dark: scheme == .dark)
    let shape = RoundedRectangle(cornerRadius: AppIcon.corner(side: side), style: .continuous)
    shape
      .fill(AppIconView.ground(paint.ground))
      .overlay {
        Text(MadeAppFacts.initial(title: app.title, filename: ""))
          .font(ChromeType.sans(AppIcon.initialSize(side: side), .semibold))
          .foregroundStyle(AppIconView.letter(paint.letter))
      }
      .overlay {
        // the dealt picture is already cut to the squircle in its pixels: drawn whole, never clipped again
        if let dealt {
          Image(uiImage: dealt)
            .resizable()
            .frame(width: side, height: side)
            .overlay { shape.strokeBorder(ChromePalette.separator, lineWidth: AppIcon.hairline) }
        }
      }
      // under a finger (item 419): dark over the squircle alone, whatever it holds
      .overlay { AppsPressDim(outline: shape) }
      .frame(width: side, height: side)
      .task(id: "\(picture?.key ?? "")|\(source == nil ? 0 : 1)") { await want() }
      .onChange(of: held, initial: true) { _, bytes in dealt = bytes.flatMap(UIImage.init(data:)) }
      .accessibilityHidden(true)
  }

  private func want() async {
    guard let source, let picture else { return }
    await source.previews.want(digest: picture.key, url: picture.url)
  }
}

/// The icon a thing wears where either kind can stand (the frame's capsule and its honest screen): an app's dealt
/// picture, a page's preview crop.
struct AppsThingIcon: View {
  let thing: AppsThing
  let side: CGFloat

  var body: some View {
    switch thing {
    case .app(let app): AppsAppIcon(app: app, side: side)
    case .page(let page): AppIconView(app: page, side: side)
    }
  }
}

/// AP-3 (2026-12-04) — the live dot (§8 "A live app wears a 12 green dot"; §2.4's table: "the live dot asleep" is a
/// mark, t4), read from the app's own row: green while it serves (`active` on an origin that answers), the quiet mark
/// while its desktop does not answer, and none while it is starting, being removed, or cannot serve (its honest screen
/// says why when it is opened).
enum AppsLiveDot: Equatable {
  case live
  case asleep

  static func of(_ app: ArtifactViewRow) -> AppsLiveDot? {
    if !app.originOnline || app.availability == .offline { return .asleep }
    return app.availability == .active ? .live : nil
  }

  var fill: Color {
    switch self {
    case .live: ChromePalette.green
    case .asleep: ChromePalette.inkT4
    }
  }
}
