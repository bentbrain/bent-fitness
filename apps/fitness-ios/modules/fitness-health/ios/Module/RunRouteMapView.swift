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
final class RunRouteMapView: ExpoView, MKMapViewDelegate {
  private let map = MKMapView()
  let onRoute = EventDispatcher()

  private var start: Date?
  private var seconds: Double?
  private var metres: Double?
  private var lineColor = UIColor.systemTeal
  private var markerColor = UIColor.label
  private var loaded: RouteQuery?
  private var route: MKPolyline?
  private var task: Task<Void, Never>?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    map.delegate = self
    map.isUserInteractionEnabled = false
    map.isScrollEnabled = false
    map.isZoomEnabled = false
    map.isRotateEnabled = false
    map.isPitchEnabled = false
    map.showsCompass = false
    map.showsUserLocation = false
    map.pointOfInterestFilter = .excludingAll
    map.accessibilityElementsHidden = true
    map.isHidden = true
    addSubview(map)
  }

  deinit { task?.cancel() }

  override func layoutSubviews() {
    super.layoutSubviews()
    map.frame = bounds
    fit()
  }

  func setStart(_ milliseconds: Double?) { start = milliseconds.map { Date(timeIntervalSince1970: $0 / 1000) } }
  func setSeconds(_ value: Double?) { seconds = value }
  func setMetres(_ value: Double?) { metres = value }
  func setDark(_ dark: Bool) { map.overrideUserInterfaceStyle = dark ? .dark : .light }

  func setColors(line: String?, marker: String?) {
    if let line = line.flatMap(UIColor.init(hex:)) { lineColor = line }
    if let marker = marker.flatMap(UIColor.init(hex:)) { markerColor = marker }
    if let route {
      map.removeOverlay(route)
      map.addOverlay(route)
    }
    for annotation in map.annotations {
      (map.view(for: annotation) as? MarkerView)?.paint(fill: color(for: annotation))
    }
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

  private func show(_ coordinates: [CLLocationCoordinate2D]?) {
    map.removeOverlays(map.overlays)
    map.removeAnnotations(map.annotations)
    route = nil
    guard let coordinates, let first = coordinates.first, let last = coordinates.last else {
      map.isHidden = true
      onRoute(["shown": false])
      return
    }
    let line = MKPolyline(coordinates: coordinates, count: coordinates.count)
    route = line
    map.addOverlay(line)
    map.addAnnotations([Marker(coordinate: first, kind: .start), Marker(coordinate: last, kind: .finish)])
    map.isHidden = false
    fit()
    onRoute(["shown": true])
  }

  private func fit() {
    guard let route, bounds.width > 0 else { return }
    let inset = 28.0
    map.setVisibleMapRect(
      route.boundingMapRect, edgePadding: UIEdgeInsets(top: inset, left: inset, bottom: inset, right: inset),
      animated: false)
  }

  private func color(for annotation: MKAnnotation) -> UIColor {
    (annotation as? Marker)?.kind == .start ? lineColor : markerColor
  }

  func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
    guard let line = overlay as? MKPolyline else { return MKOverlayRenderer(overlay: overlay) }
    let renderer = MKPolylineRenderer(polyline: line)
    renderer.strokeColor = lineColor
    renderer.lineWidth = 4
    renderer.lineJoin = .round
    renderer.lineCap = .round
    return renderer
  }

  func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
    guard annotation is Marker else { return nil }
    let view = MarkerView(annotation: annotation, reuseIdentifier: nil)
    view.paint(fill: color(for: annotation))
    return view
  }
}

/// The run a route was read for.
private struct RouteQuery: Equatable {
  let start: Date
  let seconds: Double?
  let metres: Double?
}

/// Where the run started or finished.
private final class Marker: NSObject, MKAnnotation {
  enum Kind { case start, finish }
  let coordinate: CLLocationCoordinate2D
  let kind: Kind
  init(coordinate: CLLocationCoordinate2D, kind: Kind) {
    self.coordinate = coordinate
    self.kind = kind
  }
}

/// A 14 pt dot with a white ring, so it reads on any map tile.
private final class MarkerView: MKAnnotationView {
  override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
    super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
    frame = CGRect(x: 0, y: 0, width: 14, height: 14)
    layer.cornerRadius = 7
    layer.borderWidth = 3
    layer.borderColor = UIColor.white.cgColor
    isAccessibilityElement = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  func paint(fill: UIColor) { backgroundColor = fill }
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
