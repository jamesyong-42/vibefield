import FieldDesign
import FieldProduct
import Foundation
import Observation
import SwiftUI

// AP-4 (2026-12-04; PB-1's versions, The App Window's iPhone ⋯: Reload · Versions · Open on ‹desktop›) — ⋯'s Versions
// for a published app: its kept versions as its desktop answers them (`artifact.versions`, `apps.use`, federate: the
// phone asks its home, which carries the call to the app's desktop). The phone reads them only. Putting another
// version on show and dropping one are `artifact.publish` doors, which a phone's grant never holds (the
// local-only-forever artifact mutations), so the sheet offers neither. A page has no versions door on the phone, and an
// app that is not published offers no Versions. Nothing of it has been seen on a device.

/// What the sheet knows.
enum AppsVersionsCard: Equatable {
  case reading
  case shown(current: Int64, versions: [AppVersionRow])
  /// A home from before PB-1, which does not know the door.
  case notYet
  /// The app's desktop keeps no versions of it now (it answered NOT_FOUND: no longer a published app).
  case gone
  /// The app's desktop or the home did not answer, or answered what this build cannot read.
  case unreachable
}

/// One published app's versions, read once when the sheet opens. Tests hand in their own door.
@MainActor
@Observable
final class AppsVersionsModel: Identifiable {
  private(set) var card: AppsVersionsCard = .reading

  let app: ArtifactViewRow
  @ObservationIgnored private let door: (any ChatDoor)?

  nonisolated var id: String { "versions" }

  init(door: (any ChatDoor)?, app: ArtifactViewRow) {
    self.door = door
    self.app = app
  }

  /// `artifact.versions {artifactId, device}`, carried to the app's own desktop.
  static func params(_ app: ArtifactViewRow) -> JSONValue {
    .object(["artifactId": .string(app.artifactId), "device": .string(app.originDeviceId)])
  }

  func read() async {
    guard let door else {
      card = .unreachable
      return
    }
    do {
      let answer = try ArtifactVersionsResult(json: try await door.call("artifact.versions", params: Self.params(app)))
      card = .shown(current: answer.current, versions: answer.versions)
    } catch let refusal as FieldProductError
      where refusal.code == -32601 || refusal.kind == "METHOD_NOT_FOUND"
    {
      card = .notYet
    } catch let refusal as FieldProductError where refusal.kind == "NOT_FOUND" {
      card = .gone
    } catch {
      card = .unreachable
    }
  }
}

/// The sheet's words. ‹to pick: every line; The App Window names the verb and draws no phone sheet›.
enum AppsVersionsWords {
  static let title = "Versions"
  static let reading = "Reading versions…"
  static let onShow = "On show"
  static let notYetTitle = "Versions aren't ready on this phone yet"
  static let gone = "No versions are kept for this app now"

  static func version(_ number: Int64) -> String { "Version \(number)" }

  static func notYetLine(desktop: String) -> String { "Update VibeField on \(desktop)." }

  static func cantReach(desktop: String) -> String { "Can't reach \(desktop)" }

  /// "Today · by an agent · 12 files · 482 kB" (the system's file size, in its locale).
  static func line(
    _ version: AppVersionRow, now: Date, calendar: Calendar = .current, locale: Locale = .current
  ) -> String {
    let day = AppsCardWords.day(at: version.publishedAt, now: now, calendar: calendar, locale: locale)
    let files = AppsShelf.counted(Int(version.files), "file")
    let bytes = Int64(version.bytes).formatted(.byteCount(style: .file).locale(locale))
    return [day, by(version.by), files, bytes].compactMap { $0 }.joined(separator: " · ")
  }

  /// Who published it, in a person's words; a word not heard says nothing.
  static func by(_ word: String) -> String? {
    switch word {
    case "agent": "by an agent"
    case "person": "by you"
    default: nil
    }
  }
}

/// ⋯'s Versions: a sheet of the app's kept versions, the one on show marked, newest first.
struct AppsVersionsSheet: View {
  let model: AppsVersionsModel
  let desktop: String

  private static let titleSize: CGFloat = 20
  private static let nameSize: CGFloat = 16
  private static let lineSize: CGFloat = 13

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text(AppsVersionsWords.title)
        .font(ChromeType.sans(Self.titleSize, .semibold))
        .foregroundStyle(ChromePalette.ink)
      content
      Spacer(minLength: 0)
    }
    .padding(AppsGlassRow.side)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(ChromePalette.paper.ignoresSafeArea())
    .task { await model.read() }
  }

  @ViewBuilder private var content: some View {
    switch model.card {
    case .reading:
      Text(AppsVersionsWords.reading)
        .font(ChromeType.sans(Self.lineSize))
        .foregroundStyle(ChromePalette.inkSecondary)
    case .notYet:
      words(AppsVersionsWords.notYetTitle, AppsVersionsWords.notYetLine(desktop: desktop))
    case .gone:
      words(AppsVersionsWords.gone, nil)
    case .unreachable:
      words(AppsVersionsWords.cantReach(desktop: desktop), nil)
    case .shown(let current, let versions):
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          ForEach(versions) { version in
            row(version, current: version.version == current)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }

  private func row(_ version: AppVersionRow, current: Bool) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 6) {
        Text(AppsVersionsWords.version(version.version))
          .font(ChromeType.sans(Self.nameSize, .semibold))
          .foregroundStyle(ChromePalette.ink)
        if current {
          Text(AppsVersionsWords.onShow)
            .font(ChromeType.sans(Self.lineSize, .semibold))
            .foregroundStyle(ChromePalette.inkSecondary)
        }
      }
      Text(AppsVersionsWords.line(version, now: Date()))
        .font(ChromeType.sans(Self.lineSize))
        .foregroundStyle(ChromePalette.inkTertiary)
    }
    .accessibilityElement(children: .combine)
  }

  private func words(_ title: String, _ line: String?) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title)
        .font(ChromeType.sans(Self.nameSize, .semibold))
        .foregroundStyle(ChromePalette.ink)
      if let line {
        Text(line)
          .font(ChromeType.sans(Self.lineSize))
          .foregroundStyle(ChromePalette.inkSecondary)
      }
    }
  }
}
