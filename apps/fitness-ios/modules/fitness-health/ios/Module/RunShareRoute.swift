import CoreLocation
import ExpoModulesCore
import MapKit
import UIKit

/// The run a share card reads the route for, as JavaScript sends it.
struct ShareRouteQuery: Record {
  /// When the Apple Health workout started, in milliseconds since 1970.
  @Field var startedAt: Double = 0
  @Field var seconds: Double?
  @Field var metres: Double?

  /// A plain copy: a record's fields are shared references, so it can't be kept and compared.
  var key: ShareRouteKey { ShareRouteKey(startedAt: startedAt, seconds: seconds, metres: metres) }
}

/// The run a route belongs to: when its workout started, and its moving seconds and metres to
/// tell apart workouts that started together.
struct ShareRouteKey: Hashable {
  var startedAt: Double
  var seconds: Double?
  var metres: Double?

  var start: Date { Date(timeIntervalSince1970: startedAt / 1000) }
}

/// Where a card draws the route, from `routeSlot` in `@bent/fitness-contracts/share-card`, in card
/// points, with the colours to draw it in as `#rrggbb` values.
struct ShareRouteSlot: Record {
  /// `nightMap`, `paceMap`, `sticker` or `inkLine`.
  @Field var art: String = "sticker"
  @Field var width: Double = 360
  @Field var height: Double = 640
  @Field var top: Double = 24
  @Field var right: Double = 24
  @Field var bottom: Double = 24
  @Field var left: Double = 24
  /// Pixels per card point; cards export at three.
  @Field var scale: Double = 3
  @Field var volt: String = "#c8f53b"
  @Field var ink: String = "#141612"
  /// The pace ramp from slow to fast.
  @Field var slow: String = "#226880"
  @Field var mid: String = "#28acd0"
  @Field var fast: String = "#acf0fe"
  @Field var paceFast: Double = 240
  @Field var paceSlow: Double = 420
}

/// Routes read for sharing, kept in memory while the app runs so moving between cards doesn't
/// read Apple Health again. The coordinates stay here: they never reach JavaScript, logs or the
/// network.
actor ShareRoutes {
  static let shared = ShareRoutes()
  private var routes: [ShareRouteKey: [CLLocation]] = [:]

  func locations(for key: ShareRouteKey) async -> [CLLocation] {
    if let known = routes[key] { return known }
    let found = await SyncService.shared.runRoute(start: key.start, seconds: key.seconds, metres: key.metres) ?? []
    // Keep only the latest few runs. An empty result isn't kept, so the route turns up once
    // Apple Health allows it.
    guard !found.isEmpty else { return found }
    if routes.count > 4 { routes.removeAll() }
    routes[key] = found
    return found
  }
}

/// Draws a run's route for a share card: dark map tiles with the line over them, or the line
/// alone on a clear background. The tiles come from Apple Maps, which sees the area shown.
enum ShareRouteArt {
  static func render(_ locations: [CLLocation], slot: ShareRouteSlot) async -> UIImage? {
    guard locations.count >= 2 else { return nil }
    let size = CGSize(width: slot.width, height: slot.height)
    let insets = UIEdgeInsets(top: slot.top, left: slot.left, bottom: slot.bottom, right: slot.right)
    let coordinates = locations.map(\.coordinate)
    let frame = ShareRouteFrame.fit(coordinates, in: size, insets: insets)
    let points = coordinates.map { frame.point(for: $0) }
    let withTiles = slot.art == "nightMap" || slot.art == "paceMap"
    var tiles: UIImage?
    if withTiles {
      let options = MKMapSnapshotter.Options()
      options.mapRect = frame.rect
      options.size = size
      options.scale = slot.scale
      options.traitCollection = UITraitCollection(userInterfaceStyle: .dark)
      options.pointOfInterestFilter = .excludingAll
      options.showsBuildings = false
      tiles = try? await MKMapSnapshotter(options: options).start().image
    }
    let distances = RunRoutePace.cumulative(
      locations.indices.map { $0 == 0 ? 0 : locations[$0].distance(from: locations[$0 - 1]) })
    let paces = RunRoutePace.paces(
      metres: distances, seconds: locations.map { $0.timestamp.timeIntervalSince(locations[0].timestamp) })
    return draw(points, paces: paces, tiles: tiles, withTiles: withTiles, slot: slot)
  }

  private static func draw(
    _ points: [CGPoint], paces: [Double?], tiles: UIImage?, withTiles: Bool, slot: ShareRouteSlot
  ) -> UIImage {
    let size = CGSize(width: slot.width, height: slot.height)
    let format = UIGraphicsImageRendererFormat()
    format.scale = slot.scale
    format.opaque = withTiles
    let volt = UIColor(shareHex: slot.volt) ?? .systemYellow
    let ink = UIColor(shareHex: slot.ink) ?? .black
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      let cg = context.cgContext
      if withTiles {
        // Without tiles, as offline, the route sits on the map's own dark colour.
        UIColor(red: 0.102, green: 0.110, blue: 0.094, alpha: 1).setFill()
        cg.fill(CGRect(origin: .zero, size: size))
        tiles?.draw(in: CGRect(origin: .zero, size: size))
      }
      guard let first = points.first, let last = points.last else { return }
      let path = UIBezierPath()
      path.move(to: first)
      for point in points.dropFirst() { path.addLine(to: point) }
      cg.setLineCap(.round)
      cg.setLineJoin(.round)
      func stroke(_ colour: UIColor, _ width: CGFloat) {
        cg.addPath(path.cgPath)
        cg.setStrokeColor(colour.cgColor)
        cg.setLineWidth(width)
        cg.strokePath()
      }
      switch slot.art {
      case "nightMap":
        cg.saveGState()
        cg.setShadow(offset: .zero, blur: 14, color: volt.withAlphaComponent(0.7).cgColor)
        stroke(volt.withAlphaComponent(0.3), 14)
        cg.restoreGState()
        stroke(ink, 10)
        stroke(volt, 6)
        ShareRouteMarkers.start(at: first, disc: .white, arrow: ink, in: cg)
        ShareRouteMarkers.finish(at: last, ring: .white, ink: ink, in: cg)
      case "paceMap":
        stroke(ink, 9)
        let ramp = [slot.slow, slot.mid, slot.fast].map { UIColor(shareHex: $0) ?? .systemTeal }
        var colour = ramp[1]
        cg.setLineWidth(5)
        for index in points.indices.dropFirst() {
          if let pace = paces[index] {
            colour = ShareRouteMarkers.mix(
              ramp, RunRoutePace.position(pace, fast: slot.paceFast, slow: slot.paceSlow))
          }
          cg.move(to: points[index - 1])
          cg.addLine(to: points[index])
          cg.setStrokeColor(colour.cgColor)
          cg.strokePath()
        }
        ShareRouteMarkers.start(at: first, disc: .white, arrow: ink, in: cg)
        ShareRouteMarkers.finish(at: last, ring: .white, ink: ink, in: cg)
      case "inkLine":
        stroke(ink, 6.5)
        ShareRouteMarkers.start(at: first, disc: ink, arrow: volt, in: cg)
        ShareRouteMarkers.finish(at: last, ring: ink, ink: ink, in: cg)
      default:
        // A sticker: the volt line alone, with a soft shadow so it holds up on bright photos.
        cg.setShadow(offset: CGSize(width: 0, height: 2), blur: 8, color: UIColor.black.withAlphaComponent(0.35).cgColor)
        cg.beginTransparencyLayer(auxiliaryInfo: nil)
        stroke(volt, 6.5)
        ShareRouteMarkers.start(at: first, disc: .white, arrow: ink, in: cg)
        ShareRouteMarkers.finish(at: last, ring: .white, ink: ink, in: cg)
        cg.endTransparencyLayer()
      }
    }
  }

  /// Writes `image` as a PNG in the app's caches and returns its file URL. Earlier route images
  /// are removed, as cards only ever show the latest.
  static func write(_ image: UIImage) throws -> URL {
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("share-route", isDirectory: true)
    let manager = FileManager.default
    if let old = try? manager.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]),
      old.count > 6
    {
      for file in old { try? manager.removeItem(at: file) }
    }
    try manager.createDirectory(at: folder, withIntermediateDirectories: true)
    let url = folder.appendingPathComponent("\(UUID().uuidString).png")
    guard let data = image.pngData() else { throw ShareImageException() }
    try data.write(to: url, options: .atomic)
    return url
  }
}

/// The map area that fits a route inside insets, at a box's proportions.
struct ShareRouteFrame {
  let rect: MKMapRect
  let scale: Double

  func point(for coordinate: CLLocationCoordinate2D) -> CGPoint {
    let point = MKMapPoint(coordinate)
    return CGPoint(x: (point.x - rect.minX) / scale, y: (point.y - rect.minY) / scale)
  }

  static func fit(_ coordinates: [CLLocationCoordinate2D], in size: CGSize, insets: UIEdgeInsets) -> ShareRouteFrame {
    let points = coordinates.map(MKMapPoint.init)
    let xs = points.map(\.x)
    let ys = points.map(\.y)
    let minX = xs.min() ?? 0
    let minY = ys.min() ?? 0
    let width = (xs.max() ?? 0) - minX
    let height = (ys.max() ?? 0) - minY
    let usable = CGSize(
      width: max(size.width - insets.left - insets.right, 1), height: max(size.height - insets.top - insets.bottom, 1))
    // At least 4 map points a screen point, so a route that barely moves still shows its streets.
    let scale = max(width / usable.width, height / usable.height, 4)
    let middle = CGPoint(x: insets.left + usable.width / 2, y: insets.top + usable.height / 2)
    return ShareRouteFrame(
      rect: MKMapRect(
        x: minX + width / 2 - Double(middle.x) * scale, y: minY + height / 2 - Double(middle.y) * scale,
        width: size.width * scale, height: size.height * scale),
      scale: scale)
  }
}

/// The start and finish markers the share cards and the flyover draw: a disc with a play arrow,
/// and a chequered flag disc.
enum ShareRouteMarkers {
  static func start(at point: CGPoint, disc: UIColor, arrow: UIColor, in context: CGContext, radius: CGFloat = 10) {
    context.saveGState()
    context.setFillColor(disc.cgColor)
    context.fillEllipse(in: CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2))
    let a = radius * 0.4
    context.move(to: CGPoint(x: point.x - a * 0.8, y: point.y - a * 1.2))
    context.addLine(to: CGPoint(x: point.x + a * 1.3, y: point.y))
    context.addLine(to: CGPoint(x: point.x - a * 0.8, y: point.y + a * 1.2))
    context.closePath()
    context.setFillColor(arrow.cgColor)
    context.fillPath()
    context.restoreGState()
  }

  static func finish(at point: CGPoint, ring: UIColor, ink: UIColor, in context: CGContext, radius: CGFloat = 11) {
    context.saveGState()
    let circle = CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2)
    context.addEllipse(in: circle)
    context.clip()
    let cell = radius / 2
    for row in -2..<2 {
      for col in -2..<2 {
        context.setFillColor(((row + col + 4) % 2 == 0 ? UIColor.white : ink).cgColor)
        context.fill(CGRect(x: point.x + CGFloat(col) * cell, y: point.y + CGFloat(row) * cell, width: cell, height: cell))
      }
    }
    context.restoreGState()
    context.saveGState()
    context.setStrokeColor(ring.cgColor)
    context.setLineWidth(radius * 0.23)
    context.strokeEllipse(in: circle)
    context.restoreGState()
  }

  /// The colour `position` of the way from the slow end of the ramp to the fast end.
  static func mix(_ ramp: [UIColor], _ position: Double) -> UIColor {
    let lower = position < 0.5
    let from = CIColor(color: lower ? ramp[0] : ramp[1])
    let to = CIColor(color: lower ? ramp[1] : ramp[2])
    let k = CGFloat(lower ? position * 2 : position * 2 - 1)
    return UIColor(
      red: from.red + (to.red - from.red) * k, green: from.green + (to.green - from.green) * k,
      blue: from.blue + (to.blue - from.blue) * k, alpha: 1)
  }
}

final class ShareImageException: Exception, @unchecked Sendable {
  override var reason: String { "The image couldn't be made." }
}

extension UIColor {
  /// A colour from a `#rrggbb` value.
  convenience init?(shareHex hex: String) {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return nil }
    self.init(
      red: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
      blue: CGFloat(value & 0xff) / 255, alpha: 1)
  }
}
