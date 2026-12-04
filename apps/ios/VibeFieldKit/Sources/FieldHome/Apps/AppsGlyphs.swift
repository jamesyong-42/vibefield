import SwiftUI

// A3 and A4 (2026-12-03) — the shelf's and the frame's own marks, drawn from the ruled pages' paths in the 24-unit box
// (DESIGN.md §13's `{ path }`: the bar's own path renderer), so nothing joins the phone's picks: the star (Apps and
// Pages' `STAR`, The App Window's `G.star`, one path), the globe (AP-D9's sticker, `G.globe`), Recent's clock, a
// project's folder (`islFolder`) and the expand's chevron (`KG.chevron`).

/// One of the marks, scaled from its 24-unit box into the rect it is given.
struct AppsMark: Shape {
  enum Name: Equatable {
    case star
    case globe
    case clock
    case folder
    case chevron
  }

  let name: Name

  func path(in rect: CGRect) -> Path {
    let unit = min(rect.width, rect.height) / 24
    let corner = CGPoint(x: rect.midX - 12 * unit, y: rect.midY - 12 * unit)
    let place = CGAffineTransform(translationX: corner.x, y: corner.y).scaledBy(x: unit, y: unit)
    return Self.box(name).applying(place)
  }

  /// The mark in its own 24-unit box.
  static func box(_ name: Name) -> Path {
    var path = Path()
    switch name {
    case .star:
      let points: [(CGFloat, CGFloat)] = [
        (12, 3.6), (14.35, 9.66), (20.85, 10.03), (15.8, 14.14), (17.47, 20.42), (12, 16.9), (6.53, 20.42),
        (8.2, 14.14), (3.15, 10.03), (9.65, 9.66),
      ]
      path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
      path.closeSubpath()
    case .globe:
      path.addEllipse(in: CGRect(x: 3.5, y: 3.5, width: 17, height: 17))
      path.move(to: CGPoint(x: 3.5, y: 12))
      path.addLine(to: CGPoint(x: 20.5, y: 12))
      path.move(to: CGPoint(x: 12, y: 3.5))
      path.addCurve(to: CGPoint(x: 15.6, y: 12), control1: CGPoint(x: 14.6, y: 6.1), control2: CGPoint(x: 15.6, y: 8.9))
      path.addCurve(
        to: CGPoint(x: 12, y: 20.5), control1: CGPoint(x: 15.6, y: 15.1), control2: CGPoint(x: 14.6, y: 17.9))
      path.addCurve(to: CGPoint(x: 8.4, y: 12), control1: CGPoint(x: 9.4, y: 17.9), control2: CGPoint(x: 8.4, y: 15.1))
      path.addCurve(to: CGPoint(x: 12, y: 3.5), control1: CGPoint(x: 8.4, y: 8.9), control2: CGPoint(x: 9.4, y: 6.1))
      path.closeSubpath()
    case .clock:
      path.addEllipse(in: CGRect(x: 3.6, y: 3.6, width: 16.8, height: 16.8))
      path.move(to: CGPoint(x: 12, y: 7.6))
      path.addLine(to: CGPoint(x: 12, y: 12.4))
      path.addLine(to: CGPoint(x: 15.1, y: 14.3))
    case .folder:
      path.move(to: CGPoint(x: 3.5, y: 7.5))
      path.addQuadCurve(to: CGPoint(x: 5.5, y: 5.5), control: CGPoint(x: 3.5, y: 5.5))
      path.addLine(to: CGPoint(x: 9.7, y: 5.5))
      path.addLine(to: CGPoint(x: 11.7, y: 7.7))
      path.addLine(to: CGPoint(x: 18.5, y: 7.7))
      path.addQuadCurve(to: CGPoint(x: 20.5, y: 9.7), control: CGPoint(x: 20.5, y: 7.7))
      path.addLine(to: CGPoint(x: 20.5, y: 17.5))
      path.addQuadCurve(to: CGPoint(x: 18.5, y: 19.5), control: CGPoint(x: 20.5, y: 19.5))
      path.addLine(to: CGPoint(x: 5.5, y: 19.5))
      path.addQuadCurve(to: CGPoint(x: 3.5, y: 17.5), control: CGPoint(x: 3.5, y: 19.5))
      path.closeSubpath()
    case .chevron:
      path.move(to: CGPoint(x: 9.5, y: 6))
      path.addLine(to: CGPoint(x: 15.5, y: 12))
      path.addLine(to: CGPoint(x: 9.5, y: 18))
    }
    return path
  }
}

/// A mark stroked in the pages' weight: 2 in the 24-unit box (the stroke scales with the mark), round caps and joins.
struct AppsMarkStroke: View {
  let name: AppsMark.Name
  let size: CGFloat
  var weight: CGFloat = 2

  var body: some View {
    AppsMark(name: name)
      .stroke(style: StrokeStyle(lineWidth: weight * size / 24, lineCap: .round, lineJoin: .round))
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

/// The star filled, with an edge of 1.2 in the same ink so its points read round, as the pages draw it.
struct AppsStarFilled: View {
  let size: CGFloat

  var body: some View {
    let edge = StrokeStyle(lineWidth: 1.2 * size / 24, lineJoin: .round)
    AppsMark(name: .star)
      .fill()
      .overlay { AppsMark(name: .star).stroke(style: edge) }
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}
