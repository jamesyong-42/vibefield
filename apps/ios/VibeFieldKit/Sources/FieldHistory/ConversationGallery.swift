import SwiftUI
import UIKit

// HR-V7 (2026-11-28; DESIGN.md §8 "The phone's Chat", pictures and videos: two or more stand as the phone's History
// draws a message's pictures, "and a press opens History's viewer") — A STRETCH'S PICTURES IN HISTORY'S VIEWER. The
// viewer is History's own (`HistoryGalleryView`, item 384), drawn as it is: its head, its pages, its rail. What it is
// told of each picture (`HistoryPictureFace`, by `HistoryPictureLayout.key`) is held here, and each size it asks for is
// read through the conversation's own read (`ConversationChain.picture`: History's road, the session's grant), never
// a second road. Nothing here saves, shares or copies a picture; the bytes live in this view's state and go when it
// closes.

extension ConversationMedia {
  /// Its id in the viewer: the row that carried it, then the stored member.
  public var pictureId: String { "\(timelineId)/\(asset.digest)" }
}

/// What a press on one of a stretch's pictures opens: the stretch's pictures, the one pressed, and its tile.
public struct ConversationGalleryOpen: Identifiable {
  /// The pressed picture's id (`ConversationMedia.pictureId`).
  public let id: String
  /// The stretch's pictures, in order (its videos are not among them).
  public let pictures: [ConversationMedia]
  public let session: String
  /// The keeping desktop's name, as History's words say it.
  public let desktop: String
  /// The pressed tile's picture, which stands in on its page at once.
  public let tile: UIImage

  public init(
    pressed: ConversationMedia, among pictures: [ConversationMedia], session: String, desktop: String, tile: UIImage
  ) {
    id = pressed.pictureId
    self.pictures = pictures
    self.session = session
    self.desktop = desktop
    self.tile = tile
  }

  /// The pictures as History's viewer takes a row's attachments: each one a picture, named as History names it.
  var attached: [HistoryAttached] {
    pictures.map { one in
      HistoryAttached(id: one.pictureId, picture: one.pictureId, words: Self.pictureWords(desktop))
    }
  }

  /// A thread's picture named as History names an image whose record gives no file name, the viewer's head and a
  /// tile's spoken name (`HistoryFold.attachmentWords`: its kind, then "on ‹desktop›").
  public static func pictureWords(_ desktop: String) -> String { "image on \(desktop)" }
}

/// History's viewer over a stretch's pictures, each read through the conversation's read as the viewer asks for it.
public struct ConversationGalleryView: View {
  let open: ConversationGalleryOpen
  let chain: ConversationChain

  /// What the viewer is told of each picture at each size, by `HistoryPictureLayout.key`.
  @State private var faces: [String: HistoryPictureFace]
  /// The faces asked for: a held or waiting one is not asked again; a failed one is (the next ask tries again).
  @State private var asked: Set<String> = []

  public init(open: ConversationGalleryOpen, chain: ConversationChain) {
    self.open = open
    self.chain = chain
    // every picture of the stretch on its way at its tile, so the viewer keeps each on its rail and its pages
    // (`HistoryPictureLayout.gallery` keeps a picture whose tile is held or on its way); the viewer asks for each
    var seeded: [String: HistoryPictureFace] = [:]
    for one in open.pictures { seeded[HistoryPictureLayout.key(one.pictureId, .tile)] = .waiting }
    _faces = State(initialValue: seeded)
  }

  public var body: some View {
    HistoryGalleryView(
      open: HistoryGalleryOpen(id: open.id, attached: open.attached, desktop: open.desktop, tile: open.tile),
      pictures: faces, need: need)
  }

  /// The viewer asks for a picture at a size: read once through the chain, held until the viewer closes.
  private func need(_ id: String, _ size: HistoryPictureSize) {
    let key = HistoryPictureLayout.key(id, size)
    guard let media = open.pictures.first(where: { $0.pictureId == id }) else { return }
    if asked.contains(key), faces[key] != .failed { return }
    asked.insert(key)
    faces[key] = .waiting
    Task { @MainActor in
      do {
        let bytes = try await chain.picture(session: open.session, media, tile: size == .tile)
        faces[key] = .held(bytes)
      } catch {
        faces[key] = .failed
      }
    }
  }
}
