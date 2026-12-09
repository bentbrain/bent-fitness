import ExpoModulesCore
import Photos
import UIKit

/// Sharing a run or workout: route images for share cards, the hand-off to Instagram Stories,
/// saving to Photos and the run flyover. Routes are read and drawn here, so their coordinates
/// never reach JavaScript; JavaScript gets back only finished images.
public final class RunShareModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FitnessHealthShare")

    /// Whether Apple Health has a route for this run on this iPhone.
    AsyncFunction("hasRoute") { (query: ShareRouteQuery) async -> Bool in
      await ShareRoutes.shared.locations(for: query.key).count >= 2
    }

    /// The route drawn for a card's route slot, as a PNG file URL, or nil without a route.
    AsyncFunction("renderRoute") { (query: ShareRouteQuery, slot: ShareRouteSlot) async throws -> String? in
      let locations = await ShareRoutes.shared.locations(for: query.key)
      guard let image = await ShareRouteArt.render(locations, slot: slot) else { return nil }
      return try ShareRouteArt.write(image).absoluteString
    }

    /// Opens Instagram's story composer with a card or video: `background` fills the story,
    /// `sticker` sits on top for the person to place. Answers `opened`, `notInstalled`, or
    /// `notConfigured` when this build has no Meta App ID.
    AsyncFunction("shareToInstagramStories") { (story: InstagramStory) async -> String in
      await InstagramStories.share(story)
    }

    /// Saves an image or video file to Photos, asking for add-only access the first time.
    AsyncFunction("saveToPhotos") { (file: String, video: Bool) async throws in
      try await PhotosSaver.save(file, video: video)
    }

    View(RunFlyoverView.self) {
      Events("onRoute", "onProgress", "onEnd")
      Prop("startedAt") { (view: RunFlyoverView, value: Double) in view.key.startedAt = value }
      Prop("seconds") { (view: RunFlyoverView, value: Double?) in view.key.seconds = value }
      Prop("metres") { (view: RunFlyoverView, value: Double?) in view.key.metres = value }
      Prop("satellite") { (view: RunFlyoverView, value: Bool) in view.setSatellite(value) }
      Prop("orbit") { (view: RunFlyoverView, value: Bool) in view.setOrbit(value) }
      Prop("playing") { (view: RunFlyoverView, value: Bool) in view.setPlaying(value) }
      Prop("speed") { (view: RunFlyoverView, value: Double) in view.speed = max(0.25, min(8, value)) }
      Prop("colors") { (view: RunFlyoverView, value: ShareRouteSlot) in view.setColors(value) }
      OnViewDidUpdateProps { (view: RunFlyoverView) in view.propsUpdated() }

      /// Moves the camera to `fraction` of the way along the run.
      AsyncFunction("seek") { (view: RunFlyoverView, fraction: Double) in
        view.seek(fraction)
      }.runOnQueue(.main)

      /// Records the whole flyover as a 1080 by 1920 video of `seconds`, with `overlay`, a PNG file
      /// URL, drawn over every frame. Returns the video's file URL.
      /// The recording starts before this returns, so a `cancelRecording` sent after it always
      /// finds the recording to stop.
      AsyncFunction("record") { (view: RunFlyoverView, overlay: String?, seconds: Double, promise: Promise) in
        do {
          try view.record(overlay: overlay.flatMap(URL.init(string:)), seconds: seconds) { result in
            switch result {
            case .success(let url): promise.resolve(url.absoluteString)
            case .failure(let error): promise.reject(error)
            }
          }
        } catch {
          promise.reject(error)
        }
      }.runOnQueue(.main)

      AsyncFunction("cancelRecording") { (view: RunFlyoverView) in
        view.cancelRecording()
      }.runOnQueue(.main)
    }
  }
}

struct InstagramStory: Record {
  /// File URLs of a PNG or an MP4.
  @Field var background: String?
  @Field var sticker: String?
  @Field var video: String?
  @Field var topColor: String = "#141612"
  @Field var bottomColor: String = "#141612"
}

/// Instagram's story hand-off: the media goes on the pasteboard for a few minutes, and the
/// `instagram-stories` URL opens the composer. Instagram asks for the Meta App ID the build
/// registers in Info.plist as `FitnessInstagramAppId`.
@MainActor
enum InstagramStories {
  static func share(_ story: InstagramStory) async -> String {
    guard let appId = Bundle.main.object(forInfoDictionaryKey: "FitnessInstagramAppId") as? String, !appId.isEmpty
    else { return "notConfigured" }
    guard let url = URL(string: "instagram-stories://share?source_application=\(appId)"),
      UIApplication.shared.canOpenURL(url)
    else { return "notInstalled" }
    var item: [String: Any] = [
      "com.instagram.sharedSticker.backgroundTopColor": story.topColor,
      "com.instagram.sharedSticker.backgroundBottomColor": story.bottomColor,
    ]
    func data(_ value: String?) -> Data? {
      value.flatMap(URL.init(string:)).flatMap { try? Data(contentsOf: $0) }
    }
    if let video = data(story.video) { item["com.instagram.sharedSticker.backgroundVideo"] = video }
    if let background = data(story.background) { item["com.instagram.sharedSticker.backgroundImage"] = background }
    if let sticker = data(story.sticker) { item["com.instagram.sharedSticker.stickerImage"] = sticker }
    // Kept on this iPhone, out of Universal Clipboard, for the five minutes Instagram needs.
    UIPasteboard.general.setItems([item], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(300)])
    await UIApplication.shared.open(url)
    return "opened"
  }
}

enum PhotosSaver {
  static func save(_ file: String, video: Bool) async throws {
    guard let url = URL(string: file) else { throw PhotosException() }
    let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
    guard status == .authorized || status == .limited else { throw PhotosAccessException() }
    try await PHPhotoLibrary.shared().performChanges {
      let request = PHAssetCreationRequest.forAsset()
      request.addResource(with: video ? .video : .photo, fileURL: url, options: nil)
    }
  }
}

final class PhotosException: Exception, @unchecked Sendable {
  override var reason: String { "The file couldn't be saved to Photos." }
}

final class PhotosAccessException: Exception, @unchecked Sendable {
  override var reason: String { "Allow bent Fitness to add to Photos in Settings." }
}
