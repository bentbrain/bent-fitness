import AVFoundation
import CoreLocation
import ExpoModulesCore
import MapKit
import UIKit

/// A run's route in 3D: the camera follows the run from start to finish, tilted over Apple Maps'
/// realistic elevation and 3D buildings where Apple has them, with the part run so far drawn in
/// volt over the map by `FlyoverTrail`. It reads the route from Apple Health itself, so the coordinates never reach JavaScript.
/// JavaScript sets play, speed and the map style, and hears how far along the camera is.
///
/// `record` plays the whole run once at a fixed frame rate and writes each frame, with an overlay
/// image over it, to a 9:16 video for a story.
///
/// With `orbit` on, the map gives way to `RunOrbitView`: the route in 3D over a grid, turning
/// slowly, with the same playback, progress and recording.
final class RunFlyoverView: ExpoView, MKMapViewDelegate {
  let onRoute = EventDispatcher()
  let onProgress = EventDispatcher()
  let onEnd = EventDispatcher()

  var key = ShareRouteKey(startedAt: 0)
  var speed: Double = 2

  private let map = MKMapView()
  private let orbitView = RunOrbitView(frame: .zero)
  private var orbit = false
  private var loaded: ShareRouteKey?
  private var loadTask: Task<Void, Never>?
  private var coordinates: [CLLocationCoordinate2D] = []
  private var distances: [Double] = []
  private var fraction: Double = 0
  private var playing = false
  private var satellite = false
  private var volt = UIColor(red: 0.784, green: 0.961, blue: 0.231, alpha: 1)
  private var ink = UIColor(red: 0.078, green: 0.086, blue: 0.071, alpha: 1)
  private var link: CADisplayLink?
  private var lastTick: CFTimeInterval?
  private var lastSent: CFTimeInterval = 0
  private var heading: CLLocationDirection?
  private var routeLine: MKPolyline?
  private let trail = FlyoverTrail()
  /// The recording in progress, until its call is settled.
  private var recorder: FlyoverRecorder?

  /// Seconds the whole run takes at 1×: four a kilometre, from 20 to 90.
  private var baseSeconds: Double {
    let km = (distances.last ?? 0) / 1000
    return min(90, max(20, km * 4))
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = ink
    map.delegate = self
    map.isUserInteractionEnabled = false
    map.showsCompass = false
    map.showsScale = false
    map.pointOfInterestFilter = .excludingAll
    map.overrideUserInterfaceStyle = .dark
    map.isAccessibilityElement = false
    map.accessibilityElementsHidden = true
    addSubview(map)
    addSubview(trail)
    orbitView.isHidden = true
    addSubview(orbitView)
    applyConfiguration()
  }

  deinit {
    recorder?.cancel()
    link?.invalidate()
    loadTask?.cancel()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    map.frame = bounds
    trail.frame = bounds
    orbitView.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      // Closing the flyover mid-recording discards the partial video and settles the call.
      cancelRecording()
      stopLink()
    } else if needsLink {
      startLink()
    }
  }

  /// The orbit turns while it shows, even when playback is paused.
  private var needsLink: Bool { playing || recorder?.capturing == true || orbit }

  // MARK: Props

  func setSatellite(_ value: Bool) {
    guard value != satellite else { return }
    satellite = value
    applyConfiguration()
  }

  func setOrbit(_ value: Bool) {
    guard value != orbit else { return }
    orbit = value
    orbitView.isHidden = !value
    map.isHidden = value
    trail.isHidden = value
    heading = nil
    place()
    if needsLink { startLink() } else { stopLink() }
  }

  func setPlaying(_ value: Bool) {
    playing = value
    if value, fraction >= 1 { fraction = 0 }
    if needsLink { startLink() } else { stopLink() }
  }

  func setColors(_ colors: ShareRouteSlot) {
    volt = UIColor(shareHex: colors.volt) ?? volt
    ink = UIColor(shareHex: colors.ink) ?? ink
    orbitView.volt = volt
    orbitView.ink = ink
    trail.setColors(volt: volt, ink: ink)
  }

  /// Reads the route again only when the run changes.
  func propsUpdated() {
    guard key.startedAt > 0, loaded != key else { return }
    loaded = key
    loadTask?.cancel()
    let key = key
    loadTask = Task { [weak self] in
      let found = await ShareRoutes.shared.locations(for: key)
      guard !Task.isCancelled else { return }
      await MainActor.run { self?.show(found) }
    }
  }

  func seek(_ value: Double) {
    fraction = min(1, max(0, value))
    heading = nil
    place()
    send(force: true)
  }

  // MARK: Route

  private func show(_ locations: [CLLocation]) {
    map.removeOverlays(map.overlays)
    map.removeAnnotations(map.annotations)
    routeLine = nil
    trail.clear()
    guard locations.count >= 2 else {
      coordinates = []
      distances = []
      orbitView.setRoute([], distances: [])
      onRoute(["shown": false])
      return
    }
    coordinates = locations.map(\.coordinate)
    distances = RunRoutePace.cumulative(
      locations.indices.map { $0 == 0 ? 0 : locations[$0].distance(from: locations[$0 - 1]) })
    addLines()
    orbitView.setRoute(locations, distances: distances)
    let start = FlyoverMarker(kind: .start)
    start.coordinate = coordinates[0]
    let finish = FlyoverMarker(kind: .finish)
    finish.coordinate = coordinates[coordinates.count - 1]
    map.addAnnotations([start, finish])
    fraction = 0
    heading = nil
    place()
    onRoute(["shown": true])
    send(force: true)
  }

  /// The whole route, faintly, on the map. It doesn't change during playback, so MapKit draws it once.
  private func addLines() {
    map.removeOverlays(map.overlays)
    let line = MKPolyline(coordinates: coordinates, count: coordinates.count)
    routeLine = line
    map.addOverlay(line, level: .aboveLabels)
  }

  private func applyConfiguration() {
    if satellite {
      let configuration = MKHybridMapConfiguration(elevationStyle: .realistic)
      configuration.pointOfInterestFilter = .excludingAll
      map.preferredConfiguration = configuration
    } else {
      let configuration = MKStandardMapConfiguration(elevationStyle: .realistic, emphasisStyle: .muted)
      configuration.pointOfInterestFilter = .excludingAll
      map.preferredConfiguration = configuration
    }
    // The whole route is lighter over satellite imagery; draw it again.
    if !coordinates.isEmpty { addLines() }
  }

  /// The point `fraction` of the way along the route by distance.
  private func coordinate(at fraction: Double) -> CLLocationCoordinate2D? {
    guard let located = RunRoutePace.locate(fraction, metres: distances) else { return nil }
    let from = coordinates[located.index - 1]
    let to = coordinates[located.index]
    return CLLocationCoordinate2D(
      latitude: from.latitude + (to.latitude - from.latitude) * located.through,
      longitude: from.longitude + (to.longitude - from.longitude) * located.through)
  }

  /// Puts the camera behind the runner, facing where the route goes next, and draws the run so far.
  private func place() {
    orbitView.fraction = fraction
    // The map stays where it is while the orbit shows; it moves again when it comes back.
    guard !orbit else { return }
    guard let here = coordinate(at: fraction), let total = distances.last, total > 0 else { return }
    let lookahead = min(0.08, 150 / total)
    let behind = coordinate(at: max(0, fraction - lookahead / 4)) ?? here
    let ahead = coordinate(at: min(1, fraction + lookahead)) ?? here
    let target = Self.bearing(from: behind, to: ahead)
    if let current = heading {
      let turn = (target - current + 540).truncatingRemainder(dividingBy: 360) - 180
      heading = (current + turn * 0.08 + 360).truncatingRemainder(dividingBy: 360)
    } else {
      heading = target
    }
    let camera = MKMapCamera(lookingAtCenter: here, fromDistance: 700, pitch: 60, heading: heading ?? target)
    map.setCamera(camera, animated: false)
    drawTrail(to: here, heading: camera.heading)
  }

  /// Projects the run so far through the camera and hands it to the trail. MapKit redraws an
  /// overlay tile by tile, too slowly to follow the runner, so the trail is drawn over the map.
  /// Points behind the camera have no place on screen, so the line breaks where they are.
  private func drawTrail(to here: CLLocationCoordinate2D, heading: CLLocationDirection) {
    guard let located = RunRoutePace.locate(fraction, metres: distances) else {
      trail.update(paths: [], runner: map.convert(here, toPointTo: map))
      return
    }
    let centre = MKMapPoint(here)
    let metresPerPoint = MKMetersPerMapPointAtLatitude(here.latitude)
    let radians = heading * .pi / 180
    let forward = (x: sin(radians), y: -cos(radians))
    var paths: [[CGPoint]] = []
    var current: [CGPoint] = []
    for coordinate in coordinates[0..<located.index] + [here] {
      let point = MKMapPoint(coordinate)
      let ahead = ((point.x - centre.x) * forward.x + (point.y - centre.y) * forward.y) * metresPerPoint
      if ahead > -Self.trailBehindMetres, point.distance(to: centre) < Self.trailRangeMetres {
        current.append(map.convert(coordinate, toPointTo: map))
      } else if !current.isEmpty {
        paths.append(current)
        current = []
      }
    }
    if !current.isEmpty { paths.append(current) }
    trail.update(paths: paths, runner: map.convert(here, toPointTo: map))
  }

  /// The camera sits about 600 m behind the runner; the trail keeps to points in front of it.
  private static let trailBehindMetres = 450.0
  private static let trailRangeMetres = 4000.0

  private static func bearing(from a: CLLocationCoordinate2D, to b: CLLocationCoordinate2D) -> CLLocationDirection {
    let lat1 = a.latitude * .pi / 180
    let lat2 = b.latitude * .pi / 180
    let dLon = (b.longitude - a.longitude) * .pi / 180
    let y = sin(dLon) * cos(lat2)
    let x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon)
    return (atan2(y, x) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
  }

  // MARK: Playback

  private func startLink() {
    guard link == nil, window != nil else { return }
    lastTick = nil
    let link = CADisplayLink(target: FlyoverTicker(view: self), selector: #selector(FlyoverTicker.tick(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  private func stopLink() {
    link?.invalidate()
    link = nil
  }

  fileprivate func tick(_ link: CADisplayLink) {
    if let recorder, recorder.capturing {
      recordFrame(recorder)
      return
    }
    let now = link.timestamp
    let step = lastTick.map { min(0.05, now - $0) } ?? 0
    lastTick = now
    if orbit { orbitView.angle = (orbitView.angle + step * Self.orbitDegreesPerSecond).truncatingRemainder(dividingBy: 360) }
    guard playing, !coordinates.isEmpty else { return }
    fraction = min(1, fraction + step * speed / baseSeconds)
    place()
    send(force: fraction >= 1)
    if fraction >= 1 {
      playing = false
      if !orbit { stopLink() }
      onEnd([:])
    }
  }

  private func send(force: Bool = false) {
    let now = CACurrentMediaTime()
    guard force || now - lastSent > 1.0 / 15 else { return }
    lastSent = now
    onProgress(["fraction": fraction])
  }

  // MARK: Recording

  /// Starts recording, replacing any recording in progress. `completion` runs once on the main
  /// queue with the video, or with the error that ended the recording.
  func record(overlay: URL?, seconds: Double, completion: @escaping (Result<URL, Error>) -> Void) throws {
    guard !coordinates.isEmpty else { throw FlyoverRouteException() }
    cancelRecording()
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("flyover-\(UUID().uuidString).mp4")
    let image = overlay.flatMap { UIImage(contentsOfFile: $0.path)?.cgImage }
    let length = max(5, min(60, seconds))
    let recorder = try FlyoverRecorder(url: url, seconds: length, overlay: image) { [weak self] recorder, result in
      self?.settled(recorder)
      completion(result)
    }
    playing = false
    fraction = 0
    heading = nil
    recordingAngle = orbitView.angle
    orbitView.recording = true
    place()
    recordSettle = orbit ? 0 : Self.recordSettleTicks
    self.recorder = recorder
    startLink()
  }

  /// Stop and Close: ends the recording at any point, from the first frame until the video is
  /// written, and deletes its file.
  func cancelRecording() {
    recorder?.cancel()
  }

  /// Lets go of a recording once its call is settled. A cancelled recording may still be
  /// finishing its file, which it then deletes.
  private func settled(_ recorder: FlyoverRecorder) {
    guard self.recorder === recorder else { return }
    self.recorder = nil
    orbitView.recording = false
    if !needsLink { stopLink() }
  }

  /// Writes what the map shows now, then moves the camera on by one video frame. MapKit draws a
  /// new camera position a few display frames after it's set, while the trail moves at once, so
  /// each video frame waits `recordSettleTicks` for the map to catch up. A writer that fails,
  /// for example when storage fills, ends the recording.
  private func recordFrame(_ recorder: FlyoverRecorder) {
    if recorder.writerFailed {
      recorder.fail()
      return
    }
    if recordSettle > 0 {
      recordSettle -= 1
      return
    }
    guard recorder.ready else { return }
    recorder.append(from: self)
    if recorder.writerFailed {
      recorder.fail()
      return
    }
    send()
    if recorder.finished {
      orbitView.recording = false
      recorder.finish()
      if !needsLink { stopLink() }
      fraction = 1
      send(force: true)
      return
    }
    fraction = Double(recorder.frame) / Double(max(1, recorder.total - 1))
    if orbit {
      // Whole turns, so the video ends at the angle it started.
      let seconds = Double(recorder.total) / Double(FlyoverRecorder.fps)
      let turns = max(1, (seconds * Self.orbitDegreesPerSecond / 360).rounded())
      orbitView.angle = recordingAngle + 360 * turns * Double(recorder.frame) / Double(recorder.total)
    }
    place()
    // Drawn now, so the next frame written shows this angle and point.
    if orbit { orbitView.layer.displayIfNeeded() } else { recordSettle = Self.recordSettleTicks }
  }

  private static let recordSettleTicks = 3
  private var recordSettle = 0

  /// How fast the orbit turns: once every 15 seconds.
  private static let orbitDegreesPerSecond = 24.0
  private var recordingAngle = 0.0

  // MARK: MKMapViewDelegate

  func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
    guard let line = overlay as? MKPolyline, line === routeLine else { return MKOverlayRenderer(overlay: overlay) }
    let renderer = MKPolylineRenderer(polyline: line)
    renderer.lineCap = .round
    renderer.lineJoin = .round
    renderer.strokeColor = UIColor.white.withAlphaComponent(satellite ? 0.6 : 0.3)
    renderer.lineWidth = 4
    return renderer
  }

  func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
    let view = MKAnnotationView(annotation: annotation, reuseIdentifier: nil)
    view.isAccessibilityElement = false
    if let marker = annotation as? FlyoverMarker {
      view.image = Self.markerImage(marker.kind, ink: ink)
      view.displayPriority = .required
    }
    return view
  }

  private static func markerImage(_ kind: FlyoverMarker.Kind, ink: UIColor) -> UIImage {
    UIGraphicsImageRenderer(size: CGSize(width: 30, height: 30)).image { context in
      let centre = CGPoint(x: 15, y: 15)
      switch kind {
      case .start: ShareRouteMarkers.start(at: centre, disc: .white, arrow: ink, in: context.cgContext, radius: 12)
      case .finish: ShareRouteMarkers.finish(at: centre, ring: .white, ink: ink, in: context.cgContext, radius: 13)
      }
    }
  }
}

/// The display link's target, holding the view weakly so the link doesn't keep it alive.
private final class FlyoverTicker: NSObject {
  weak var view: RunFlyoverView?

  init(view: RunFlyoverView) {
    self.view = view
  }

  @objc func tick(_ link: CADisplayLink) {
    guard let view else {
      link.invalidate()
      return
    }
    view.tick(link)
  }
}

/// The run so far, drawn over the map in screen points: a glow, a casing and the volt line, with
/// the runner's dot at the end. `RunFlyoverView` projects the route for each frame.
final class FlyoverTrail: UIView {
  private let glow = CAShapeLayer()
  private let casing = CAShapeLayer()
  private let line = CAShapeLayer()
  private let runner = CALayer()

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    for (layer, width) in [(glow, 16.0), (casing, 9.0), (line, 5.0)] {
      layer.fillColor = nil
      layer.lineWidth = width
      layer.lineCap = .round
      layer.lineJoin = .round
      self.layer.addSublayer(layer)
    }
    runner.bounds = CGRect(x: 0, y: 0, width: 44, height: 44)
    runner.isHidden = true
    layer.addSublayer(runner)
    setColors(
      volt: UIColor(red: 0.784, green: 0.961, blue: 0.231, alpha: 1),
      ink: UIColor(red: 0.078, green: 0.086, blue: 0.071, alpha: 1))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  func setColors(volt: UIColor, ink: UIColor) {
    glow.strokeColor = volt.withAlphaComponent(0.35).cgColor
    casing.strokeColor = ink.cgColor
    line.strokeColor = volt.cgColor
    runner.contents = Self.runnerImage(volt: volt, ink: ink).cgImage
    runner.contentsScale = UIScreen.main.scale
  }

  func update(paths: [[CGPoint]], runner point: CGPoint) {
    let path = CGMutablePath()
    for points in paths where points.count >= 2 { path.addLines(between: points) }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for layer in [glow, casing, line] { layer.path = path }
    runner.position = point
    runner.isHidden = false
    CATransaction.commit()
  }

  func clear() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for layer in [glow, casing, line] { layer.path = nil }
    runner.isHidden = true
    CATransaction.commit()
  }

  private static func runnerImage(volt: UIColor, ink: UIColor) -> UIImage {
    UIGraphicsImageRenderer(size: CGSize(width: 44, height: 44)).image { context in
      let cg = context.cgContext
      cg.setFillColor(volt.withAlphaComponent(0.3).cgColor)
      cg.fillEllipse(in: CGRect(x: 2, y: 2, width: 40, height: 40))
      cg.setFillColor(ink.cgColor)
      cg.fillEllipse(in: CGRect(x: 12, y: 12, width: 20, height: 20))
      cg.setFillColor(volt.cgColor)
      cg.fillEllipse(in: CGRect(x: 15, y: 15, width: 14, height: 14))
    }
  }
}

final class FlyoverMarker: MKPointAnnotation {
  enum Kind { case start, finish }
  let kind: Kind

  init(kind: Kind) {
    self.kind = kind
    super.init()
  }
}

/// Writes flyover frames to an H.264 video at 30 frames a second, 1080 by 1920, cropping the
/// view's middle to 9:16 and drawing the overlay over each frame. `FlyoverRecording` decides how
/// each recording ends; this applies its steps to the writer, the file and the call.
final class FlyoverRecorder {
  static let size = CGSize(width: 1080, height: 1920)
  static let fps: Int32 = 30

  let total: Int
  private(set) var frame = 0
  private var state = FlyoverRecording()
  private var completion: ((FlyoverRecorder, Result<URL, Error>) -> Void)?
  private let url: URL
  private let writer: AVAssetWriter
  private let input: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private let overlay: CGImage?

  var capturing: Bool { state.capturing }
  var ready: Bool { input.isReadyForMoreMediaData }
  var finished: Bool { frame >= total }
  var writerFailed: Bool { writer.status == .failed }

  /// `completion` runs once, on the main queue, when the recording's call is settled.
  init(
    url: URL, seconds: Double, overlay: CGImage?,
    completion: @escaping (FlyoverRecorder, Result<URL, Error>) -> Void
  ) throws {
    self.url = url
    self.overlay = overlay
    self.completion = completion
    total = Int(seconds * Double(Self.fps))
    writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    input = AVAssetWriterInput(
      mediaType: .video,
      outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: Int(Self.size.width),
        AVVideoHeightKey: Int(Self.size.height),
        AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 10_000_000],
      ])
    input.expectsMediaDataInRealTime = false
    adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: Int(Self.size.width),
        kCVPixelBufferHeightKey as String: Int(Self.size.height),
      ])
    guard writer.canAdd(input) else { throw FlyoverRecordingException() }
    writer.add(input)
    guard writer.startWriting() else {
      try? FileManager.default.removeItem(at: url)
      throw FlyoverRecordingException()
    }
    writer.startSession(atSourceTime: .zero)
  }

  func append(from view: UIView) {
    guard let pool = adaptor.pixelBufferPool else { return }
    var made: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
    guard let buffer = made else { return }
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard
      let context = CGContext(
        data: CVPixelBufferGetBaseAddress(buffer), width: Int(Self.size.width), height: Int(Self.size.height),
        bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else { return }
    // UIKit draws top-down; the pixel buffer is bottom-up.
    context.translateBy(x: 0, y: Self.size.height)
    context.scaleBy(x: 1, y: -1)
    UIGraphicsPushContext(context)
    let bounds = view.bounds
    let scale = max(Self.size.width / bounds.width, Self.size.height / bounds.height)
    let drawn = CGSize(width: bounds.width * scale, height: bounds.height * scale)
    view.drawHierarchy(
      in: CGRect(
        x: (Self.size.width - drawn.width) / 2, y: (Self.size.height - drawn.height) / 2, width: drawn.width,
        height: drawn.height),
      afterScreenUpdates: false)
    if let overlay {
      UIImage(cgImage: overlay).draw(in: CGRect(origin: .zero, size: Self.size))
    }
    UIGraphicsPopContext()
    let time = CMTime(value: CMTimeValue(frame), timescale: Self.fps)
    if adaptor.append(buffer, withPresentationTime: time) { frame += 1 }
  }

  /// The last frame is written: finishes the file.
  func finish() { apply(state.handle(.lastFrame)) }

  /// Stop or Close.
  func cancel() { apply(state.handle(.cancel)) }

  /// The writer failed while frames were going to it.
  func fail() { apply(state.handle(.writerFailed)) }

  private func apply(_ step: FlyoverRecording.Step) {
    switch step.writer {
    case .cancel:
      if writer.status == .writing { writer.cancelWriting() }
    case .finish:
      guard writer.status == .writing else {
        apply(state.handle(.written(completed: false)))
        return
      }
      input.markAsFinished()
      // Holds the recorder until the file is written, so a recording closed meanwhile still
      // deletes it.
      writer.finishWriting { [self] in
        let completed = writer.status == .completed
        DispatchQueue.main.async { self.apply(self.state.handle(.written(completed: completed))) }
      }
    case nil:
      break
    }
    if step.deleteFile { try? FileManager.default.removeItem(at: url) }
    guard let outcome = step.settle, let completion else { return }
    self.completion = nil
    switch outcome {
    case .video: completion(self, .success(url))
    case .cancelled: completion(self, .failure(FlyoverCancelledException()))
    case .failed: completion(self, .failure(FlyoverRecordingException()))
    }
  }
}

final class FlyoverRouteException: Exception, @unchecked Sendable {
  override var reason: String { "This run has no route in Apple Health to fly over." }
}

final class FlyoverRecordingException: Exception, @unchecked Sendable {
  override var reason: String { "The video couldn't be made. Try again." }
}

final class FlyoverCancelledException: Exception, @unchecked Sendable {
  override var reason: String { "Recording stopped." }
}
