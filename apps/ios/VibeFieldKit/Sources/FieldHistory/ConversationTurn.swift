import AVFoundation
import FieldProduct
import Foundation
import RosettaClient

// HR-V7 (2026-11-27; S7.2, S11; DESIGN.md §8 "The phone's Chat", the thread) — A TURN, AS THE PHONE'S THREAD TAKES IT.
// rosetta's Swift client gives a session's turns (`ConversationTurn`): its identity, its prompt and its parts as rows,
// and the whole turn as the daemon sent it (`json`). The thread's rules read a turn from that JSON
// (`ChatThreadTurn(json:)`, FieldProduct, which has no rosetta dependency), so this file is the bridge: the turn's
// JSON into FieldProduct's, and what the view draws beside the rules: each reply's words, and the pictures and videos
// of a turn's stretches as rosetta's own assets, read later through the conversation's read (`ConversationRead`).

/// A picture or a video a stretch of a turn holds, as rosetta names it: the row that carried it and the stored asset.
public struct ConversationMedia: Sendable, Equatable {
  public let timelineId: String
  public let asset: AssetRef

  public init(timelineId: String, asset: AssetRef) {
    self.timelineId = timelineId
    self.asset = asset
  }

  /// A video the phone plays (`video/mp4`, `video/quicktime`); any other stored member is a picture.
  public var isVideo: Bool {
    let essence = asset.mediaType.split(separator: ";").first.map(String.init) ?? asset.mediaType
    return ["video/mp4", "video/quicktime"].contains(essence.trimmingCharacters(in: .whitespaces).lowercased())
  }

  /// Its stored size in bytes, as a video's tile says it (vfp-6b, 2026-11-28).
  public var byteLen: Int64 { asset.byteLen }
}

/// A video of the thread, playable in place (vfp-6b, 2026-11-28): rosetta's member, read by range as it plays. The
/// view keeps it while its row stands and cancels it when the row leaves.
@MainActor
public final class ConversationVideo {
  private let member: PlayableMember

  init(_ member: PlayableMember) { self.member = member }

  /// The video as AVFoundation plays it.
  public var asset: AVURLAsset { member.asset }

  /// Every read ends, and none starts again.
  public func cancel() { member.cancel() }
}

public enum ConversationTurns {
  /// The turn as the thread's rules read it; nil for a turn they cannot read (no key).
  public static func facts(_ turn: ConversationTurn) -> ChatThreadTurn? {
    try? ChatThreadTurn(json: product(turn.json))
  }

  /// Each reply of the turn, by its row's timeline id: its words as History's projection reads them (the same reading
  /// the phone's History draws a reply with), or "" for one with none.
  public static func replies(_ turn: ConversationTurn) -> [String: String] {
    var out: [String: String] = [:]
    for part in turn.parts {
      guard case .reply(let entry) = part else { continue }
      out[entry.timelineId] = HistoryProjection.projected(entry: entry)?.row.text ?? ""
    }
    return out
  }

  /// Each stretch's pictures and videos, by the stretch's first ordinal (the flow's run key ends with it), in order. A
  /// medium whose asset does not read is passed over, as the tolerant reader passes over what it does not know.
  public static func media(_ turn: ConversationTurn) -> [Int64: [ConversationMedia]] {
    var out: [Int64: [ConversationMedia]] = [:]
    for part in turn.parts {
      guard case .run(let run) = part, let first = run["first_ordinal"]?.intValue else { continue }
      let media = (run["media"]?.arrayValue ?? []).compactMap { each -> ConversationMedia? in
        guard let id = each["timeline_id"]?.stringValue, let asset = asset(each["attachment"]) else { return nil }
        return ConversationMedia(timelineId: id, asset: asset)
      }
      if !media.isEmpty { out[first] = media }
    }
    return out
  }

  /// The turn as the handoff of a reply as it arrives reads it (HR-V5b, vfp-9, 2026-11-28; S18; the shared view's
  /// `latestOf`): its session, its newest reply's ordinal, and how many replies it holds.
  public static func latest(_ session: String, _ turn: ConversationTurn) -> ChatStreamLatest {
    var replies = 0
    var last: Int64?
    for part in turn.parts {
      guard case .reply(let entry) = part else { continue }
      replies += 1
      last = entry.ordinal
    }
    return ChatStreamLatest(sessionId: session, lastReplyOrdinal: last, replies: replies)
  }

  /// A stretch's opened row as the thread's rules read it (`ChatThreadRules.rowWords`): the row's every field, as
  /// rosetta sent it (vfp-6b, 2026-11-28).
  public static func row(_ entry: TimelineEntry) -> FieldProduct.JSONValue {
    .object(entry.fields.mapValues(product))
  }

  /// A stored asset from an attachment's JSON: the attachment's own `asset`, else the attachment itself when it names
  /// one (`url`, `digest`, `media_type`, `byte_len`).
  static func asset(_ attachment: RosettaJSON?) -> AssetRef? {
    guard let attachment else { return nil }
    let stored = attachment["asset"] ?? attachment
    guard let url = stored["url"]?.stringValue, let digest = stored["digest"]?.stringValue,
      let mediaType = stored["media_type"]?.stringValue, let byteLen = stored["byte_len"]?.intValue
    else { return nil }
    return AssetRef(url: url, digest: digest, mediaType: mediaType, byteLen: byteLen)
  }

  /// rosetta's JSON as FieldProduct's: the same tree.
  static func product(_ value: RosettaJSON) -> FieldProduct.JSONValue {
    switch value {
    case .null: .null
    case .bool(let flag): .bool(flag)
    case .int(let number): .int(number)
    case .double(let number): .double(number)
    case .string(let text): .string(text)
    case .array(let items): .array(items.map(product))
    case .object(let fields): .object(fields.mapValues(product))
    }
  }
}
