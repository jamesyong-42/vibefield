import AVFoundation
import AVKit
import FieldDesign
import FieldHistory
import FieldProduct
import SwiftUI
import UIKit

// HR-V7 (vfp-6b, 2026-11-28; HR-D29 (a), HR-D10, HR-R10; DESIGN.md §8 "The phone's Chat", the thread, "Pictures and
// videos") — A STRETCH'S PICTURES AND VIDEOS on the phone's thread, read through the conversation's own reads
// (`ConversationChain`: History's road, one grant a session). Pictures come by the read the phone's History has, and
// video is new on the phone:
// - one picture stands as wide as the reply's column, fitted whole, at most 480 tall;
// - two or more stand as the phone's History draws a message's pictures: tiles of 104, 8 apart, corners 10;
// - a press on a picture opens History's viewer over the stretch's pictures (`ConversationGalleryView`), on the one
//   pressed (HR-V7, 2026-11-28);
// - a video stands as wide as the column, its corners 14, showing its first frame, its length and its size, with a
//   play disc of 44 at its centre; a press plays it in place (AVKit's player, its own scrubber), and leaving its row
//   pauses it and ends its reads.
// First frames are kept in memory, sixteen at most, never on disk. A picture that can't be read keeps its place on
// the fill and says "Couldn't load this picture." with Try again (HR-V7, 2026-11-28; DESIGN.md §8, §9 "Chat's
// words"); a frame that can't be read keeps its place on the fill: the row never goes blank, and the rest of the
// thread is read on. The play disc is named "Play video".

struct ChatThreadMedia: View {
  let media: [ConversationMedia]
  let session: String
  let chain: ConversationChain
  /// The reply's column, in points.
  let column: CGFloat
  /// The keeping desktop's name, as History's viewer says it.
  let desktop: String

  /// History's viewer, while a press holds it open.
  @State private var gallery: ConversationGalleryOpen?

  /// DESIGN.md's figures (§8 "The phone's Chat", pictures and videos; §8 "The phone's session document").
  static let tallest: CGFloat = 480
  static let tile: CGFloat = 104
  static let tileGap: CGFloat = 8
  static let tileCorner: CGFloat = 10
  static let videoCorner: CGFloat = 14
  static let disc: CGFloat = 44

  var body: some View {
    let pictures = media.filter { !$0.isVideo }
    let videos = media.filter(\.isVideo)
    VStack(alignment: .leading, spacing: Self.tileGap) {
      if pictures.count == 1, let one = pictures.first {
        ChatThreadPicture(media: one, session: session, chain: chain, tile: false, desktop: desktop) {
          open(one, among: pictures, $0)
        }
          .frame(maxWidth: column > 0 ? column : nil, maxHeight: Self.tallest, alignment: .leading)
      } else if pictures.count > 1 {
        LazyVGrid(
          columns: [GridItem(.adaptive(minimum: Self.tile, maximum: Self.tile), spacing: Self.tileGap)],
          alignment: .leading, spacing: Self.tileGap
        ) {
          ForEach(Array(pictures.enumerated()), id: \.offset) { _, picture in
            ChatThreadPicture(media: picture, session: session, chain: chain, tile: true, desktop: desktop) {
              open(picture, among: pictures, $0)
            }
            .frame(width: Self.tile, height: Self.tile)
              .clipShape(RoundedRectangle(cornerRadius: Self.tileCorner, style: .continuous))
          }
        }
        .frame(maxWidth: column > 0 ? column : nil, alignment: .leading)
      }
      ForEach(Array(videos.enumerated()), id: \.offset) { index, video in
        ChatThreadVideo(media: video, session: session, chain: chain, column: column, place: index)
      }
    }
    .fullScreenCover(item: $gallery) { open in ConversationGalleryView(open: open, chain: chain) }
  }

  /// A press on a picture: History's viewer over the stretch's pictures, on the one pressed.
  private func open(_ pressed: ConversationMedia, among pictures: [ConversationMedia], _ tile: UIImage) {
    gallery = ConversationGalleryOpen(
      pressed: pressed, among: pictures, session: session, desktop: desktop, tile: tile)
  }
}

/// One picture: a tile of several, or the one picture drawn whole. A press opens History's viewer on it; one that
/// can't be read says so on its place, with Try again.
struct ChatThreadPicture: View {
  let media: ConversationMedia
  let session: String
  let chain: ConversationChain
  let tile: Bool
  /// The keeping desktop's name: the picture's spoken name says it, as History's tiles do.
  let desktop: String
  /// A press on the picture drawn: History's viewer, opened on it.
  let onOpen: (UIImage) -> Void

  @State private var image: UIImage?
  @State private var failed = false
  /// Try again's count: each press reads the picture afresh.
  @State private var attempt = 0

  var body: some View {
    Group {
      if let image {
        Button {
          onOpen(image)
        } label: {
          if tile {
            Image(uiImage: image).resizable().scaledToFill()
          } else {
            Image(uiImage: image).resizable().scaledToFit()
          }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(ConversationGalleryOpen.pictureWords(desktop))
      } else {
        Rectangle().fill(ChromePalette.fill).aspectRatio(tile ? 1 : 4 / 3, contentMode: .fit)
          .overlay {
            if failed {
              VStack(spacing: 6) {
                Text(ChatFlowWords.mediaFailed)
                  .font(ChromeType.sans(13))
                  .foregroundStyle(ChromePalette.inkTertiary)
                  .multilineTextAlignment(.center)
                Button(ChatFlowWords.mediaRetry) {
                  failed = false
                  attempt += 1
                }
                .font(ChromeType.sans(13, .medium))
                .foregroundStyle(ChromePalette.ink)
              }
              .padding(8)
            }
          }
      }
    }
    .task(id: "\(session)/\(media.timelineId)/\(tile)/\(attempt)") {
      guard image == nil else { return }
      do {
        image = UIImage(data: try await chain.picture(session: session, media, tile: tile))
        failed = image == nil
      } catch {
        // a row that left the page ends its read: that is no failure
        if !Task.isCancelled { failed = true }
      }
    }
  }
}

/// A video's first frames, sixteen at most, in memory alone.
@MainActor
enum ChatThreadFrames {
  private static let kept: NSCache<NSString, Frame> = {
    let cache = NSCache<NSString, Frame>()
    cache.countLimit = 16
    return cache
  }()

  final class Frame {
    let image: CGImage
    init(_ image: CGImage) { self.image = image }
  }

  static func frame(_ key: String) -> CGImage? { kept.object(forKey: key as NSString)?.image }
  static func keep(_ image: CGImage, _ key: String) { kept.setObject(Frame(image), forKey: key as NSString) }
}

/// A video: its first frame, its length and its size, and a press that plays it in place.
struct ChatThreadVideo: View {
  let media: ConversationMedia
  let session: String
  let chain: ConversationChain
  let column: CGFloat
  /// its place among the stretch's videos
  let place: Int

  @Environment(\.displayScale) private var scale
  @State private var frame: CGImage?
  @State private var length: String?
  @State private var video: ConversationVideo?
  @State private var player: AVPlayer?

  private var key: String { "\(session)/\(media.timelineId)/\(place)" }
  private var width: CGFloat { column > 0 ? column : 280 }
  private var aspect: CGFloat {
    guard let frame, frame.height > 0 else { return 16 / 9 }
    return CGFloat(frame.width) / CGFloat(frame.height)
  }

  /// Its length, then its size, as the tile says them.
  private var caption: String {
    let size = ByteCountFormatter.string(fromByteCount: media.byteLen, countStyle: .file)
    return length.map { "\($0) · \(size)" } ?? size
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ZStack {
        if let player {
          VideoPlayer(player: player)
        } else {
          if let frame {
            Image(decorative: frame, scale: 1).resizable().scaledToFill()
          } else {
            Rectangle().fill(ChromePalette.fill)
          }
          Button(action: play) {
            FieldGlyph(.resume, size: 18)
              .foregroundStyle(ChromePalette.ink)
              .frame(width: ChatThreadMedia.disc, height: ChatThreadMedia.disc)
              .background(Circle().fill(.ultraThinMaterial))
          }
          .buttonStyle(.plain)
          .accessibilityLabel(ChatFlowWords.mediaPlay)
        }
      }
      .frame(width: width, height: width / aspect)
      .clipShape(RoundedRectangle(cornerRadius: ChatThreadMedia.videoCorner, style: .continuous))
      Text(caption)
        .font(ChromeType.sans(13))
        .monospacedDigit()
        .foregroundStyle(ChromePalette.inkTertiary)
    }
    .task(id: key) { await load() }
    .onDisappear(perform: leave)
  }

  /// Its first frame (kept, or read at the column's pixel width) and its length.
  private func load() async {
    if frame == nil {
      if let kept = ChatThreadFrames.frame(key) {
        frame = kept
      } else {
        let edge = width * scale
        if let read = try? await chain.firstFrame(
          session: session, media, maximumSize: CGSize(width: edge, height: edge))
        {
          ChatThreadFrames.keep(read, key)
          frame = read
        }
      }
    }
    guard length == nil, let made = member() else { return }
    if let duration = try? await made.asset.load(.duration), duration.isNumeric {
      length = Duration.seconds(duration.seconds).formatted(.time(pattern: .minuteSecond))
    }
  }

  /// The video as rosetta reads it, made once while its row stands.
  private func member() -> ConversationVideo? {
    if let video { return video }
    guard let made = try? chain.video(session: session, media) else { return nil }
    video = made
    return made
  }

  private func play() {
    guard let made = member() else { return }
    let next = AVPlayer(playerItem: AVPlayerItem(asset: made.asset))
    player = next
    next.play()
  }

  /// Its row leaves: it pauses, and its reads end.
  private func leave() {
    player?.pause()
    player = nil
    video?.cancel()
    video = nil
  }
}
