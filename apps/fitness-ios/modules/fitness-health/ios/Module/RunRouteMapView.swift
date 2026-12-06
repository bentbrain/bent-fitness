import CoreImage
import CoreLocation
import ExpoModulesCore
import MapKit
import UIKit

/// A run's route on a map, read from Apple Health on this iPhone. The view
/// finds the workout from the run's start, moving time and distance, and
/// draws its route coloured by pace, with start and finish markers and the
/// moment the charts' scrubber points at. The coordinates stay in this view:
/// they never reach JavaScript, logs or the network. JavaScript sends only
/// how far along the run the scrubber is. The view sends `onRoute` with
/// `{ shown }`, so the screen can leave the map out when there's no single
/// matching workout or no route to read.
///
/// The map is a still image: MapKit renders the tiles with a snapshotter,
/// and the route and markers are drawn over them here. Apple Maps serves
/// the tiles, so it sees the area shown; the route's points stay here. The
/// route sits inside `routeInsets`, clear of the controls and the sheet
/// over the map. It's drawn again when the size, insets, colours or
/// appearance change. The scrubbed point is a layer over the image, so it
/// moves without drawing the map again.
final class RunRouteMapView: ExpoView {
  private let image = UIImageView()
  private let halo = CAShapeLayer()
  private let dot = CAShapeLayer()
  let onRoute = EventDispatcher()

  private var start: Date?
  private var seconds: Double?
  private var metres: Double?
  private var colors = RouteColors()
  private var paceRange = PaceRange()
  private var scrub: Double?
  private var style = UIUserInterfaceStyle.unspecified
  private var loaded: RouteQuery?
  private var locations: [CLLocation] = []
  private var drawn: Look?
  /// The route's points in the image and the metres run at each, once drawn.
  private var projected: [CGPoint] = []
  private var distances: [Double] = []
  private var task: Task<Void, Never>?
  private var snapshotter: MKMapSnapshotter?
  private var insets = RouteInsets()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    image.contentMode = .scaleToFill
    image.isAccessibilityElement = false
    image.accessibilityElementsHidden = true
    addSubview(image)
    halo.path = UIBezierPath(ovalIn: CGRect(x: -10, y: -10, width: 20, height: 20)).cgPath
    dot.path = UIBezierPath(ovalIn: CGRect(x: -6, y: -6, width: 12, height: 12)).cgPath
    dot.lineWidth = 2.5
    for layer in [halo, dot] {
      layer.isHidden = true
      self.layer.addSublayer(layer)
    }
  }

  deinit {
    task?.cancel()
    snapshotter?.cancel()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    image.frame = bounds
    render()
  }

  func setStart(_ milliseconds: Double?) { start = milliseconds.map { Date(timeIntervalSince1970: $0 / 1000) } }
  func setSeconds(_ value: Double?) { seconds = value }
  func setMetres(_ value: Double?) { metres = value }

  func setDark(_ dark: Bool) {
    style = dark ? .dark : .light
    render()
  }

  func setColors(_ value: RouteColors) {
    colors = value
    render()
    placeScrub()
  }

  func setPaceRange(_ value: PaceRange) {
    paceRange = value
    render()
  }

  /// The space to keep the route clear of on each side, in points.
  func setInsets(_ value: RouteInsets) {
    insets = value
    render()
  }

  /// How far along the run the charts' scrubber is, from 0 to 1; nil or below 0 hides the point.
  func setScrub(_ fraction: Double?) {
    scrub = fraction.flatMap { $0 >= 0 ? $0 : nil }
    placeScrub()
  }

  /// Reads the route again only when the run changes.
  func propsUpdated() {
    guard let start else { return }
    let query = RouteQuery(start: start, seconds: seconds, metres: metres)
    if loaded == query { return }
    loaded = query
    task?.cancel()
    let seconds = seconds
    let metres = metres
    task = Task { [weak self] in
      let locations = await SyncService.shared.runRoute(start: start, seconds: seconds, metres: metres)
      guard !Task.isCancelled else { return }
      await MainActor.run { self?.show(locations) }
    }
  }

  private func show(_ found: [CLLocation]?) {
    locations = found ?? []
    drawn = nil
    projected = []
    distances = []
    image.image = nil
    placeScrub()
    onRoute(["shown": !locations.isEmpty])
    render()
  }

  /// Renders the map for the current route, size and appearance, unless it already shows them.
  private func render() {
    guard !locations.isEmpty, bounds.width > 0, bounds.height > 0 else { return }
    let scale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 2
    let look = Look(
      size: bounds.size, scale: scale, style: style, colors: colors, paceRange: paceRange, insets: insets)
    if look == drawn { return }
    drawn = look
    snapshotter?.cancel()
    let coordinates = locations.map(\.coordinate)
    let frame = Self.frame(for: coordinates, in: bounds.size, insets: insets.edges)
    let options = MKMapSnapshotter.Options()
    options.mapRect = frame.rect
    options.size = bounds.size
    options.scale = scale
    options.traitCollection = UITraitCollection(userInterfaceStyle: style)
    options.pointOfInterestFilter = .excludingAll
    options.showsBuildings = false
    let snapshotter = MKMapSnapshotter(options: options)
    self.snapshotter = snapshotter
    let distances = RunRoutePace.cumulative(
      locations.indices.map { $0 == 0 ? 0 : locations[$0].distance(from: locations[$0 - 1]) })
    let paces = RunRoutePace.paces(
      metres: distances, seconds: locations.map { $0.timestamp.timeIntervalSince(locations[0].timestamp) })
    let points = coordinates.map { frame.point(for: $0) }
    // The route shows straight away, and again over the tiles once they arrive.
    image.image = Self.draw(points, paces: paces, over: nil, look: look)
    projected = points
    self.distances = distances
    placeScrub()
    snapshotter.start { [weak self] snapshot, _ in
      // Without tiles, as offline, the route stays on its own.
      guard let self, self.drawn == look, let tiles = snapshot?.image else { return }
      self.image.image = Self.draw(points, paces: paces, over: tiles, look: look)
    }
  }

  /// Moves the scrubbed point along the route by distance, without animation so it keeps up with the finger.
  private func placeScrub() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    guard let scrub, projected.count == distances.count,
      let located = RunRoutePace.locate(scrub, metres: distances)
    else {
      halo.isHidden = true
      dot.isHidden = true
      return
    }
    let from = projected[located.index - 1]
    let to = projected[located.index]
    let through = CGFloat(located.through)
    let point = CGPoint(x: from.x + (to.x - from.x) * through, y: from.y + (to.y - from.y) * through)
    let volt = colors.scrub.flatMap(UIColor.init(hex:)) ?? .systemYellow
    halo.fillColor = volt.withAlphaComponent(0.35).cgColor
    dot.fillColor = volt.cgColor
    dot.strokeColor = (colors.scrubRing.flatMap(UIColor.init(hex:)) ?? .black).cgColor
    for layer in [halo, dot] {
      layer.position = point
      layer.isHidden = false
    }
  }

  /// The map area that fits the route inside `insets`, at the view's proportions.
  private static func frame(
    for coordinates: [CLLocationCoordinate2D], in size: CGSize, insets: UIEdgeInsets
  ) -> MapFrame {
    let points = coordinates.map(MKMapPoint.init)
    let xs = points.map(\.x)
    let ys = points.map(\.y)
    let bounds = MKMapRect(
      x: xs.min() ?? 0, y: ys.min() ?? 0, width: (xs.max() ?? 0) - (xs.min() ?? 0),
      height: (ys.max() ?? 0) - (ys.min() ?? 0))
    let usable = CGSize(
      width: max(size.width - insets.left - insets.right, 1), height: max(size.height - insets.top - insets.bottom, 1))
    // Map points for each screen point, at least 4 (about 230 m across the card), so a
    // route that barely moves still shows its streets.
    let scale = max(bounds.width / usable.width, bounds.height / usable.height, 4)
    let width = size.width * scale
    let height = size.height * scale
    // The route's middle sits in the middle of the space inside the insets.
    let middle = CGPoint(x: insets.left + usable.width / 2, y: insets.top + usable.height / 2)
    return MapFrame(
      rect: MKMapRect(
        x: bounds.midX - Double(middle.x) * scale, y: bounds.midY - Double(middle.y) * scale, width: width,
        height: height),
      scale: scale)
  }

  /// The tiles, if any, with the route coloured by pace over a casing, and its start and finish markers.
  private static func draw(_ points: [CGPoint], paces: [Double?], over tiles: UIImage?, look: Look) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = look.scale
    let colors = look.colors
    let marker = colors.marker.flatMap(UIColor.init(hex:)) ?? .label
    let casing = colors.casing.flatMap(UIColor.init(hex:)) ?? .systemBackground
    let ramp = [colors.slow, colors.mid, colors.fast].map { $0.flatMap(UIColor.init(hex:)) ?? .systemTeal }
    return UIGraphicsImageRenderer(size: look.size, format: format).image { context in
      tiles?.draw(in: CGRect(origin: .zero, size: look.size))
      guard let first = points.first, let last = points.last else { return }
      let cg = context.cgContext
      cg.setLineCap(.round)
      cg.setLineJoin(.round)
      let route = UIBezierPath()
      route.move(to: first)
      for point in points.dropFirst() { route.addLine(to: point) }
      cg.addPath(route.cgPath)
      cg.setStrokeColor(casing.cgColor)
      cg.setLineWidth(7.5)
      cg.strokePath()
      // Each segment in its pace's colour; a segment without a plausible pace takes the last one's.
      var color = ramp[1]
      cg.setLineWidth(4.5)
      for index in points.indices.dropFirst() {
        if let pace = paces[index] {
          color = mix(ramp, RunRoutePace.position(pace, fast: look.paceRange.fast, slow: look.paceRange.slow))
        }
        cg.move(to: points[index - 1])
        cg.addLine(to: points[index])
        cg.setStrokeColor(color.cgColor)
        cg.strokePath()
      }
      start(at: first, fill: marker, casing: casing, in: cg)
      finish(at: last, fill: marker, ink: colors.markerInk.flatMap(UIColor.init(hex:)) ?? .systemBackground, casing: casing, in: cg)
    }
  }

  /// The colour `position` of the way from the slow end of the ramp to the fast end.
  private static func mix(_ ramp: [UIColor], _ position: Double) -> UIColor {
    let lower = position < 0.5
    let from = CIColor(color: lower ? ramp[0] : ramp[1])
    let to = CIColor(color: lower ? ramp[1] : ramp[2])
    let k = CGFloat(lower ? position * 2 : position * 2 - 1)
    return UIColor(
      red: from.red + (to.red - from.red) * k, green: from.green + (to.green - from.green) * k,
      blue: from.blue + (to.blue - from.blue) * k, alpha: 1)
  }

  /// The start: a ringed dot in the casing colour with a small hole.
  private static func start(at point: CGPoint, fill: UIColor, casing: UIColor, in context: CGContext) {
    for (radius, color) in [(7.5, casing), (5.5, fill), (2, casing)] {
      context.setFillColor(color.cgColor)
      context.fillEllipse(in: CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2))
    }
  }

  /// The finish: a larger ringed dot with a flag.
  private static func finish(at point: CGPoint, fill: UIColor, ink: UIColor, casing: UIColor, in context: CGContext) {
    for (radius, color) in [(11.0, casing), (9.0, fill)] {
      context.setFillColor(color.cgColor)
      context.fillEllipse(in: CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2))
    }
    let configuration = UIImage.SymbolConfiguration(pointSize: 9, weight: .bold)
    guard let flag = UIImage(systemName: "flag", withConfiguration: configuration)?.withTintColor(ink, renderingMode: .alwaysOriginal)
    else { return }
    flag.draw(at: CGPoint(x: point.x - flag.size.width / 2, y: point.y - flag.size.height / 2))
  }
}

/// The route's colours as `#rrggbb` token values: the pace ramp from slow to fast, the casing under
/// the route, the start and finish markers with the flag's colour, and the scrubbed point with its ring.
struct RouteColors: Record, Equatable {
  @Field var slow: String?
  @Field var mid: String?
  @Field var fast: String?
  @Field var casing: String?
  @Field var marker: String?
  @Field var markerInk: String?
  @Field var scrub: String?
  @Field var scrubRing: String?

  static func == (a: RouteColors, b: RouteColors) -> Bool {
    [a.slow, a.mid, a.fast, a.casing, a.marker, a.markerInk, a.scrub, a.scrubRing]
      == [b.slow, b.mid, b.fast, b.casing, b.marker, b.markerInk, b.scrub, b.scrubRing]
  }
}

/// The paces at the ends of the colour ramp, in seconds a kilometre, as the legend shows them.
struct PaceRange: Record, Equatable {
  @Field var fast: Double = 240
  @Field var slow: Double = 420

  static func == (a: PaceRange, b: PaceRange) -> Bool { a.fast == b.fast && a.slow == b.slow }
}

/// Space to keep the route clear of, in points from each edge.
struct RouteInsets: Record, Equatable {
  @Field var top: Double = 28
  @Field var left: Double = 28
  @Field var bottom: Double = 28
  @Field var right: Double = 28

  var edges: UIEdgeInsets { UIEdgeInsets(top: top, left: left, bottom: bottom, right: right) }

  static func == (a: RouteInsets, b: RouteInsets) -> Bool {
    a.top == b.top && a.left == b.left && a.bottom == b.bottom && a.right == b.right
  }
}

/// The run a route was read for.
private struct RouteQuery: Equatable {
  let start: Date
  let seconds: Double?
  let metres: Double?
}

/// What the image was drawn for.
private struct Look: Equatable {
  let size: CGSize
  let scale: CGFloat
  let style: UIUserInterfaceStyle
  let colors: RouteColors
  let paceRange: PaceRange
  let insets: RouteInsets
}

/// The map area an image shows, and the map points for each of its points.
private struct MapFrame {
  let rect: MKMapRect
  let scale: Double

  /// Where a coordinate falls in the image.
  func point(for coordinate: CLLocationCoordinate2D) -> CGPoint {
    let point = MKMapPoint(coordinate)
    return CGPoint(x: (point.x - rect.minX) / scale, y: (point.y - rect.minY) / scale)
  }
}

extension UIColor {
  /// A colour from a `#rrggbb` token value.
  fileprivate convenience init?(hex: String) {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return nil }
    self.init(
      red: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
      blue: CGFloat(value & 0xff) / 255, alpha: 1)
  }
}
