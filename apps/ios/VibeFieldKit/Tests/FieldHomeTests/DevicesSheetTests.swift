import FieldDesign
import FieldMesh
import FieldProduct
import Foundation
import Testing

@testable import FieldHome

/// DV-6 (track DV, DV-D1 A and DV-D3 A; DESIGN.md §8 "The phone's corner", amended 2026-12-01) — the phone's Devices:
/// the Me menu's row says your desktops' marks in words, the Devices sheet's cards stand your home first with what runs
/// on each and each one's profiles (a desktop's own by its machine's name, wearing it), then this phone's own card; and
/// Agent Profiles groups by home once a second desktop is read, the home's own profile going by its machine's name.
///
/// No key path and no `try` inside an #expect/#require argument: hoisted into a `let` first (T10f's kit trap).
@Suite("the phone's Devices: the row, the sheet's cards and Agent Profiles by home")
@MainActor
struct DevicesSheetTests {
  typealias Row = FieldHomeModel.AccountFace.DesktopRow

  static let desktops: [Row] = [
    Row(id: "dev-mbp", name: "MacBook Pro", word: nil, wantsTheUser: false, platform: "darwin"),
    Row(id: "dev-mini", name: "Mac mini", word: nil, wantsTheUser: true, platform: "darwin"),
    Row(id: "dev-tower", name: "Windows box", word: AccountDisplay.asleep, wantsTheUser: false, platform: "win32"),
  ]

  static func reading(home: String) throws -> MetersReading {
    var reading = try AgentProfilesPageTests.reading()
    reading.home = home
    return reading
  }

  @Test("the Me menu's Devices row says each desktop by name, an asleep one said so")
  func rowLabel() {
    let label = DevicesMenuRow.label(Self.desktops)
    #expect(label == "Devices: MacBook Pro, Mac mini, Windows box, asleep")
    let none = DevicesMenuRow.label([])
    #expect(none == "Devices")
  }

  @Test("the sheet stands your home first, says each one's state and what runs there, then this phone")
  func cards() throws {
    let counts: [String: DevicesSheetWords.Counts] = [
      "dev-mini": .init(working: 2, waiting: 1, idle: 0),
      "dev-mbp": .init(),
    ]
    let words = DevicesSheetWords(
      desktops: Self.desktops, home: "dev-mini", counts: counts,
      readings: ["dev-mini": try Self.reading(home: "dev-mini")], phone: "This iPhone",
      now: AgentProfilesPageTests.now)
    let ids = words.cards.map(\.id)
    #expect(ids == ["dev-mini", "dev-mbp", "dev-tower"])
    let states = words.cards.map(\.state)
    #expect(states == ["Your home · awake", "Awake", "Asleep"])
    let home = try #require(words.cards.first)
    #expect(home.attention)
    let lines = home.sessions.map(\.words)
    #expect(lines == ["2 working", "1 waiting for you"])
    let quiet = words.cards.map(\.quiet)
    #expect(quiet == [nil, DevicesSheetWords.nothingRuns, DevicesSheetWords.asleepNote])
    let feet = words.cards.map(\.foot)
    #expect(feet == ["macOS", "macOS", "Windows"])
    #expect(words.phoneName == "This iPhone")
    #expect(words.phoneLine == "Home: Mac mini")
  }

  @Test("a desktop's own profile goes by its machine's name and wears its machine; its others keep their own")
  func profiles() throws {
    let words = DevicesSheetWords(
      desktops: Self.desktops, home: "dev-mini", counts: nil,
      readings: ["dev-mini": try Self.reading(home: "dev-mini")], phone: "This iPhone",
      now: AgentProfilesPageTests.now)
    let home = try #require(words.cards.first)
    let names = home.profiles.map(\.name)
    #expect(names.first == "Mac mini")
    #expect(names.contains("Work"))
    let machines = home.profiles.map(\.machine)
    #expect(machines.first == .macos)
    #expect(machines.dropFirst().allSatisfy { $0 == nil })
    // with the field not live nothing is counted: no sessions line, no "nothing runs"
    #expect(home.sessions.isEmpty)
    #expect(home.quiet == nil)
    // a desktop not read lists no profiles
    let unread = words.cards.last?.profiles.count
    #expect(unread == 0)
  }

  @Test("Agent Profiles groups by home with a second desktop: the home's own by its machine, each peer under its name")
  func pageByHome() throws {
    let reading = try AgentProfilesPageTests.reading()
    let peer = PeerHome(id: "dev-tower", name: "Windows box", os: .windows, reading: try Self.reading(home: "dev-tower"))
    let lens = AgentProfilesPageTests.lens(reading)
    let words = AgentProfilesWords(
      reading: reading, lens: lens, home: "Mac mini", now: AgentProfilesPageTests.now, homeOS: .macos, peers: [peer])
    let own = words.profiles.first { $0.profileId == "native" }
    #expect(own?.name == "Mac mini")
    #expect(own?.machine == .macos)
    let groups = words.groups.map(\.name)
    #expect(groups == ["Windows box"])
    let rows = words.groups.first?.rows ?? []
    let first = rows.first
    #expect(first?.name == "Windows box")
    #expect(first?.machine == .windows)
    let checked = rows.contains { $0.checked }
    #expect(!checked)
    // one desktop: the page as it was
    let alone = AgentProfilesPageTests.words(reading)
    #expect(alone.groups.isEmpty)
    let thisMac = alone.profiles.first { $0.profileId == "native" }
    #expect(thisMac?.name != "studio")
    #expect(thisMac?.machine == nil)
  }
}
