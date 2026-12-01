import FieldDesign
import FieldMesh
import FieldProduct
import Foundation
import SwiftUI

// DV-6 (track DV, DV-D1 A; DESIGN.md §8 "The phone's corner", amended 2026-12-01) — THE DEVICES SHEET. The Me menu's
// Devices row opens it: the Devices map's card for each desktop, your home first, then this phone's own card, on the
// phone's glass sheet. The page drew the sheet's map at touch size above the cards; the cards come first, an open call
// in DESIGN.md §8 "The phone's corner" (DV-6, 2026-12-01).
// `DevicesSheetWords` is every word (pure): the desktops as the corner lists them, what runs on each (the field's rows),
// and each one's profiles (`MetersFeed`'s reading of the home and of its peers). The view draws what it is handed.

struct DevicesSheetWords: Equatable {
  /// What runs on a desktop, by state, each after its dot (the Mac card's words).
  struct SessionLine: Equatable, Identifiable {
    enum State: String, Equatable {
      case working, waiting, idle
    }

    let state: State
    let words: String
    var id: String { state.rawValue }
  }

  /// What runs on a desktop: working, waiting for you, idle.
  struct Counts: Equatable {
    var working = 0
    var waiting = 0
    var idle = 0
    var total: Int { working + waiting + idle }
  }

  struct Card: Equatable, Identifiable {
    let id: String
    let name: String
    let os: DeviceMark.OS
    /// "Your home · awake", "Awake", "Asleep", "Reconnecting"
    let state: String
    let attention: Bool
    let sessions: [SessionLine]
    /// in place of the sessions: "Nothing runs here now.", or an asleep desktop's note
    let quiet: String?
    let profiles: [AgentProfilesWords.ProfileRow]
    /// "macOS"
    let foot: String
  }

  let cards: [Card]
  /// this phone's own card: "This iPhone", "Home: Mac mini"
  let phoneName: String
  let phoneLine: String

  static let title = "Devices"
  static let nothingRuns = "Nothing runs here now."
  static let asleepNote = "Its sessions answer when it wakes. What you opened from it stays where you left it."

  /// - Parameters:
  ///   - desktops: the corner's rows (the link's desktops, then the remembered asleep ones)
  ///   - home: the home's device id
  ///   - counts: what runs on each desktop, by its device id (`counts(of:home:)`); nil while the field is not live
  ///   - readings: each desktop's profiles and meters (the home's and its peers', `MetersFeed`)
  init(
    desktops: [FieldHomeModel.AccountFace.DesktopRow], home: String?, counts: [String: Counts]?,
    readings: [String: MetersReading], phone: String, now: Date
  ) {
    let ordered = desktops.filter { $0.id == home } + desktops.filter { $0.id != home }
    cards = ordered.map { row in
      let asleep = row.word == AccountDisplay.asleep
      let isHome = row.id == home
      let word = row.word.map(Self.capitalized) ?? "Awake"
      let state = isHome ? "Your home · \(row.word ?? "awake")" : word
      let count = counts?[row.id] ?? Counts()
      let lines = asleep || counts == nil ? [] : Self.sessionLines(count)
      let quiet: String? =
        asleep ? Self.asleepNote : counts != nil && count.total == 0 ? Self.nothingRuns : nil
      let os = DeviceMark.OS(platform: row.platform)
      let profiles = readings[row.id].map { Self.profileRows($0, name: row.name, os: os, now: now) } ?? []
      return Card(
        id: row.id, name: row.name, os: os, state: state, attention: row.wantsTheUser, sessions: lines, quiet: quiet,
        profiles: profiles, foot: os == .unknown ? "A desktop" : os.label)
    }
    phoneName = phone
    let homeName = desktops.first { $0.id == home }?.name
    phoneLine = homeName.map { "Home: \($0)" } ?? "No home yet"
  }

  static func capitalized(_ word: String) -> String { word.prefix(1).uppercased() + word.dropFirst() }

  static func sessionLines(_ counts: Counts) -> [SessionLine] {
    var lines: [SessionLine] = []
    if counts.working > 0 { lines.append(.init(state: .working, words: "\(counts.working) working")) }
    if counts.waiting > 0 { lines.append(.init(state: .waiting, words: "\(counts.waiting) waiting for you")) }
    if counts.idle > 0 { lines.append(.init(state: .idle, words: "\(counts.idle) idle")) }
    return lines
  }

  /// A desktop's profiles as its card lists them: its own first, by its machine's name and wearing it.
  static func profileRows(_ reading: MetersReading, name: String, os: DeviceMark.OS, now: Date)
    -> [AgentProfilesWords.ProfileRow]
  {
    AgentProfilesWords.peerRows(PeerHome(id: reading.home ?? name, name: name, os: os, reading: reading), now: now)
  }

  /// What runs on each desktop, from the field's rows: a blocked run waits for you, a working one works, the rest are
  /// idle. A row of the home's own board (`isSelf`) is the home's.
  static func counts(of rows: [RemoteFieldRow], home: String?) -> [String: Counts] {
    var out: [String: Counts] = [:]
    for row in rows {
      let device = row.isSelf ? (home ?? row.device) : row.device
      var count = out[device] ?? Counts()
      switch row.row.monitor.status {
      case .blocked: count.waiting += 1
      case .working: count.working += 1
      case .idle: count.idle += 1
      }
      out[device] = count
    }
    return out
  }
}

/// The Devices sheet: a card per desktop, then this phone's.
struct DevicesSheet: View {
  let words: DevicesSheetWords
  /// a profile row's circle, by desktop and profile (the card's reading)
  let geometry: (String, String?) -> BandsGeometry
  let mark: (String) -> String

  @Environment(\.dismiss) private var dismiss

  static let rowCircle: Double = 36

  var body: some View {
    NavigationStack {
      List {
        ForEach(words.cards) { card in
          Section {
            cardHead(card)
            if !card.sessions.isEmpty || card.quiet != nil {
              sessions(card)
            }
            ForEach(card.profiles) { row in
              DevicesProfileRow(row: row, geometry: geometry(card.id, row.profileId), mark: mark)
            }
          } footer: {
            Text(card.foot)
              .font(ChromeType.mono(11))
              .foregroundStyle(ChromePalette.inkTertiary)
          }
          .chromeRows()
        }
        Section {
          HStack(spacing: 12) {
            Image(systemName: "iphone")
              .font(.system(size: 22, weight: .regular))
              .foregroundStyle(ChromePalette.inkSecondary)
              .frame(width: 36)
            VStack(alignment: .leading, spacing: 1) {
              Text(words.phoneName)
                .font(ChromeListType.row)
                .foregroundStyle(ChromePalette.ink)
              Text(words.phoneLine)
                .font(ChromeListType.detail)
                .foregroundStyle(ChromePalette.inkTertiary)
            }
          }
          .frame(minHeight: 52)
          .accessibilityElement(children: .combine)
        }
        .chromeRows()
      }
      .chromeList()
      .navigationTitle(DevicesSheetWords.title)
      .navigationBarTitleDisplayMode(.large)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          if #available(iOS 26.0, *) {
            Button(role: .close) { dismiss() }
          } else {
            Button("Done") { dismiss() }
              .fontWeight(.semibold)
          }
        }
      }
    }
    .tint(ChromePalette.ink)
  }

  private func cardHead(_ card: DevicesSheetWords.Card) -> some View {
    HStack(spacing: 12) {
      DeviceMark(os: card.os, size: 26)
        .foregroundStyle(ChromePalette.ink)
        .frame(width: 36)
      VStack(alignment: .leading, spacing: 1) {
        Text(card.name)
          .font(ChromeListType.row.weight(.semibold))
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(1)
        HStack(spacing: 6) {
          if card.attention {
            Circle().fill(ChromePalette.attention).frame(width: 6, height: 6)
          }
          Text(card.state)
            .font(ChromeListType.detail)
            .foregroundStyle(card.attention ? ChromePalette.attention : ChromePalette.inkTertiary)
        }
      }
    }
    .frame(minHeight: 52)
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(card.name), \(card.os.label), \(card.state)")
  }

  private func sessions(_ card: DevicesSheetWords.Card) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("Sessions")
        .font(ChromeListType.detail.weight(.semibold))
        .foregroundStyle(ChromePalette.inkSecondary)
      if let quiet = card.quiet {
        Text(quiet)
          .font(ChromeListType.detail)
          .foregroundStyle(ChromePalette.inkTertiary)
          .fixedSize(horizontal: false, vertical: true)
      } else {
        HStack(spacing: 12) {
          ForEach(card.sessions) { line in
            HStack(spacing: 5) {
              Circle().fill(Self.ink(line.state)).frame(width: 7, height: 7)
              Text(line.words)
                .font(ChromeListType.detail)
                .foregroundStyle(line.state == .waiting ? ChromePalette.attention : ChromePalette.inkSecondary)
            }
          }
        }
      }
    }
    .padding(.vertical, 4)
    .accessibilityElement(children: .combine)
  }

  static func ink(_ state: DevicesSheetWords.SessionLine.State) -> Color {
    switch state {
    case .working: ChromePalette.green
    case .waiting: ChromePalette.attention
    case .idle: ChromePalette.inkTertiary
    }
  }
}

/// A desktop's profile on its card: its circle at 36 (a desktop's own wearing its machine), its name and line, its word.
private struct DevicesProfileRow: View {
  let row: AgentProfilesWords.ProfileRow
  let geometry: BandsGeometry
  let mark: (String) -> String

  var body: some View {
    HStack(spacing: 12) {
      BandsDial(geometry: geometry, profile: row.profile, machine: row.machine, ground: ChromePalette.fill, mark: mark)
      VStack(alignment: .leading, spacing: 1) {
        Text(row.name)
          .font(ChromeListType.row)
          .foregroundStyle(ChromePalette.ink)
          .lineLimit(1)
        Text(row.line)
          .font(ChromeListType.detail)
          .foregroundStyle(ChromePalette.inkTertiary)
          .lineLimit(1)
      }
      Spacer(minLength: 8)
      if let word = row.word {
        Text(word)
          .font(.subheadline.weight(row.hot ? .semibold : .regular))
          .monospacedDigit()
          .foregroundStyle(row.hot ? ChromePalette.attention : ChromePalette.inkTertiary)
      }
    }
    .frame(minHeight: 56)
    .accessibilityElement(children: .combine)
  }
}
