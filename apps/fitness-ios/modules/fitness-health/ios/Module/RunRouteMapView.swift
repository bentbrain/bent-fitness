import CoreLocation
import ExpoModulesCore
import MapKit
import UIKit

/// A run's route on a map, read from Apple Health on this iPhone. The view
/// finds the workout from the run's start, moving time and distance, and
/// draws its route in the run colour with start and finish markers. The
/// coordinates stay in this view: they never reach JavaScript, logs or the
/// network. It sends `onRoute` with `{ shown }`, so the screen can leave the
/// card out when there's no single matching workout or no route to read.
///
/// The map is a still image: MapKit renders the tiles with a snapshotter,
/// and the route and markers are drawn over them here. It's drawn again
/// when the size, colours or appearance change.
final class RunRouteMapView: ExpoView {
  private let image = UIImageView()
  let onRoute = EventDispatcher()

  private var start: Date?
  private var seconds: Double?
  private var metres: Double?
  private var lineColor = UIColor.systemTeal
  private var markerColor = UIColor.label
  private var style = UIUserInterfaceStyle.unspecified
  private var loaded: RouteQuery?
  private var coordinates: [CLLocationCoordinate2D] = []
  private var drawn: Look?
  private var task: Task<Void, Never>?
  private var snapshotter: MKMapSnapshotter?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    image.contentMode = .scaleToFill
    image.isAccessibilityElement = false
    image.accessibilityElementsHidden = true
    addSubview(image)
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

  func setColors(line: String?, marker: String?) {
    if let line = line.flatMap(UIColor.init(hex:)) { lineColor = line }
    if let marker = marker.flatMap(UIColor.init(hex:)) { markerColor = marker }
    render()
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
      let coordinates = await SyncService.shared.runRoute(start: start, seconds: seconds, metres: metres)
      guard !Task.isCancelled else { return }
      await MainActor.run { self?.show(coordinates) }
    }
  }

  private func show(_ found: [CLLocationCoordinate2D]?) {
    coordinates = found ?? []
    drawn = nil
    image.image = nil
    onRoute(["shown": !coordinates.isEmpty])
    render()
  }

  /// Renders the map for the current route, size and appearance, unless it already shows them.
  private func render() {
    guard !coordinates.isEmpty, bounds.width > 0, bounds.height > 0 else { return }
    let scale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 2
    let look = Look(size: bounds.size, scale: scale, style: style, line: lineColor, marker: markerColor)
    if look == drawn { return }
    drawn = look
    snapshotter?.cancel()
    let frame = Self.frame(for: coordinates, in: bounds.size, inset: 28)
    let options = MKMapSnapshotter.Options()
    options.mapRect = frame.rect
    options.size = bounds.size
    options.scale = scale
    options.traitCollection = UITraitCollection(userInterfaceStyle: style)
    options.pointOfInterestFilter = .excludingAll
    options.showsBuildings = false
    let snapshotter = MKMapSnapshotter(options: options)
    self.snapshotter = snapshotter
    let coordinates = coordinates
    snapshotter.start { [weak self] snapshot, _ in
      guard let self, self.drawn == look else { return }
      // Without tiles, as offline, the route still shows on the card.
      self.image.image = Self.draw(coordinates, over: snapshot?.image, frame: frame, look: look)
    }
  }

  /// The map area that fits the route with `inset` points around it, at the view's proportions.
  private static func frame(for coordinates: [CLLocationCoordinate2D], in size: CGSize, inset: CGFloat) -> MapFrame {
    let points = coordinates.map(MKMapPoint.init)
    let xs = points.map(\.x)
    let ys = points.map(\.y)
    let bounds = MKMapRect(
      x: xs.min() ?? 0, y: ys.min() ?? 0, width: (xs.max() ?? 0) - (xs.min() ?? 0),
      height: (ys.max() ?? 0) - (ys.min() ?? 0))
    let usable = CGSize(width: max(size.width - inset * 2, 1), height: max(size.height - inset * 2, 1))
    // Map points for each screen point, at least 4 (about 230 m across the card), so a
    // route that barely moves still shows its streets.
    let scale = max(bounds.width / usable.width, bounds.height / usable.height, 4)
    let width = size.width * scale
    let height = size.height * scale
    return MapFrame(
      rect: MKMapRect(x: bounds.midX - width / 2, y: bounds.midY - height / 2, width: width, height: height),
      scale: scale)
  }

  /// The tiles, if any, with the route and its start and finish markers drawn over them.
  private static func draw(
    _ coordinates: [CLLocationCoordinate2D], over tiles: UIImage?, frame: MapFrame, look: Look
  ) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = look.scale
    return UIGraphicsImageRenderer(size: look.size, format: format).image { context in
      tiles?.draw(in: CGRect(origin: .zero, size: look.size))
      let points = coordinates.map { coordinate -> CGPoint in
        let point = MKMapPoint(coordinate)
        return CGPoint(
          x: (point.x - frame.rect.minX) / frame.scale, y: (point.y - frame.rect.minY) / frame.scale)
      }
      guard let first = points.first, let last = points.last else { return }
      let route = UIBezierPath()
      route.move(to: first)
      for point in points.dropFirst() { route.addLine(to: point) }
      route.lineWidth = 4
      route.lineJoinStyle = .round
      route.lineCapStyle = .round
      look.line.setStroke()
      route.stroke()
      marker(at: last, fill: look.marker, in: context.cgContext)
      marker(at: first, fill: look.line, in: context.cgContext)
    }
  }

  /// A 14 pt dot with a white ring, so it reads on any map tile.
  private static func marker(at point: CGPoint, fill: UIColor, in context: CGContext) {
    let dot = CGRect(x: point.x - 7, y: point.y - 7, width: 14, height: 14)
    context.setFillColor(UIColor.white.cgColor)
    context.fillEllipse(in: dot)
    context.setFillColor(fill.cgColor)
    context.fillEllipse(in: dot.insetBy(dx: 3, dy: 3))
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
  let line: UIColor
  let marker: UIColor
}

/// The map area an image shows, and the map points for each of its points.
private struct MapFrame {
  let rect: MKMapRect
  let scale: Double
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
