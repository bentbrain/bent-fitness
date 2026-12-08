import CoreLocation
import UIKit

/// A run's route as a 3D line over a flat grid, turning slowly, with height taken from the GPS
/// altitude and exaggerated so the climbs read at a glance. The part run so far is volt, a faint
/// shadow on the grid and thin drop lines show how high each stretch sits, and a pin drops from
/// the runner to the ground. The flyover shows it in place of the map.
final class RunOrbitView: UIView {
  /// A route point in the orbit's own units: the route's longer side spans 1, and height starts at 0.
  private struct Point {
    var x: Double
    var y: Double
    var z: Double
    /// How far along the route by distance, from 0 to 1.
    var along: Double
  }

  private struct Projected {
    var point: CGPoint
    var ground: CGPoint
    var depth: Double
  }

  /// The camera's angle above the ground.
  private static let tilt = 34.0 * Double.pi / 180
  /// The most the height is stretched, and the height the tallest point is stretched towards.
  private static let maximumExaggeration = 10.0
  private static let targetRelief = 0.26

  private var points: [Point] = []
  private var extent = 0.75
  var volt = UIColor(red: 0.784, green: 0.961, blue: 0.231, alpha: 1)
  var ink = UIColor(red: 0.078, green: 0.086, blue: 0.071, alpha: 1) {
    didSet { backgroundColor = ink }
  }
  /// How far along the run the runner is, from 0 to 1.
  var fraction: Double = 0 {
    didSet { if fraction != oldValue { setNeedsDisplay() } }
  }
  /// The orbit's turn, in degrees.
  /// While recording, the route sits where a 9:16 story shows it; on screen it sits below the
  /// Flyover's controls, which cover the top of the view.
  var recording = false {
    didSet { if recording != oldValue { setNeedsDisplay() } }
  }

  var angle: Double = 0 {
    didSet { if angle != oldValue { setNeedsDisplay() } }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = ink
    isOpaque = true
    contentMode = .redraw
    isAccessibilityElement = false
    accessibilityElementsHidden = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  /// Takes the route's points and their distances from the start, in metres.
  func setRoute(_ locations: [CLLocation], distances: [Double]) {
    guard locations.count >= 2, let origin = locations.first, let total = distances.last, total > 0 else {
      points = []
      setNeedsDisplay()
      return
    }
    let cosLat = cos(origin.coordinate.latitude * .pi / 180)
    let altitudes = Self.smoothed(Self.altitudes(locations))
    var raw: [Point] = []
    raw.reserveCapacity(locations.count)
    for (index, location) in locations.enumerated() {
      raw.append(
        Point(
          x: (location.coordinate.longitude - origin.coordinate.longitude) * 111_195 * cosLat,
          y: (location.coordinate.latitude - origin.coordinate.latitude) * 111_195,
          z: altitudes[index],
          along: distances[index] / total))
    }
    let minX = raw.map(\.x).min() ?? 0
    let maxX = raw.map(\.x).max() ?? 0
    let minY = raw.map(\.y).min() ?? 0
    let maxY = raw.map(\.y).max() ?? 0
    let minZ = raw.map(\.z).min() ?? 0
    let maxZ = raw.map(\.z).max() ?? 0
    let scale = max(maxX - minX, maxY - minY, 100)
    let relief = (maxZ - minZ) / scale
    let exaggeration = relief > 0 ? min(Self.maximumExaggeration, max(1, Self.targetRelief / relief)) : 1
    // Keeps drawing light on long runs while keeping the finish.
    let stride = max(1, Int((Double(raw.count) / 1400).rounded(.up)))
    points = raw.enumerated()
      .filter { $0.offset % stride == 0 || $0.offset == raw.count - 1 }
      .map { _, point in
        Point(
          x: (point.x - (minX + maxX) / 2) / scale,
          y: (point.y - (minY + maxY) / 2) / scale,
          z: (point.z - minZ) / scale * exaggeration,
          along: point.along)
      }
    // One size for every angle, so the route doesn't grow and shrink as it turns.
    extent = points.reduce(0.75) { max($0, hypot($1.x, $1.y) + $1.z) }
    setNeedsDisplay()
  }

  /// GPS altitudes, carrying the last good one over readings without a vertical fix.
  private static func altitudes(_ locations: [CLLocation]) -> [Double] {
    var last = locations.first(where: { $0.verticalAccuracy >= 0 })?.altitude ?? 0
    return locations.map { location in
      if location.verticalAccuracy >= 0 { last = location.altitude }
      return last
    }
  }

  /// A moving average over nine readings, which takes out GPS altitude jitter.
  private static func smoothed(_ values: [Double]) -> [Double] {
    guard values.count > 2 else { return values }
    let reach = 4
    return values.indices.map { index in
      let low = max(0, index - reach)
      let high = min(values.count - 1, index + reach)
      return values[low...high].reduce(0, +) / Double(high - low + 1)
    }
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    context.setFillColor(ink.cgColor)
    context.fill(bounds)
    guard points.count >= 2 else { return }
    let view = Projection(
      angle: angle, centre: CGPoint(x: bounds.midX, y: bounds.height * (recording ? 0.45 : 0.66)),
      scale: min(bounds.width * 1.04, bounds.height * (recording ? 0.54 : 0.46)) / (2 * extent))
    context.setLineCap(.round)
    context.setLineJoin(.round)
    let projected = points.map(view.project)
    drawGround(in: context, view: view, projected: projected)
    drawRoute(in: context, projected: projected)
    drawRunner(in: context, view: view)
  }

  /// Where the orbit's points land on screen, turned by `angle` and seen from `tilt` above.
  private struct Projection {
    let centre: CGPoint
    let scale: Double
    let cosTurn: Double
    let sinTurn: Double
    let sinTilt = sin(RunOrbitView.tilt)
    let cosTilt = cos(RunOrbitView.tilt)

    init(angle: Double, centre: CGPoint, scale: Double) {
      self.centre = centre
      self.scale = scale
      cosTurn = cos(angle * .pi / 180)
      sinTurn = sin(angle * .pi / 180)
    }

    /// The screen point and its depth: larger is farther from the camera.
    func screen(_ x: Double, _ y: Double, _ z: Double) -> (CGPoint, Double) {
      let rx = x * cosTurn - y * sinTurn
      let ry = x * sinTurn + y * cosTurn
      let sy = -ry * sinTilt - z * cosTilt
      return (CGPoint(x: centre.x + rx * scale, y: centre.y + sy * scale), ry * cosTilt - z * sinTilt)
    }

    func project(_ point: Point) -> Projected {
      let (onScreen, depth) = screen(point.x, point.y, point.z)
      return Projected(point: onScreen, ground: screen(point.x, point.y, 0).0, depth: depth)
    }
  }

  /// The grid, the route's shadow on it and the drop lines.
  private func drawGround(in context: CGContext, view: Projection, projected: [Projected]) {
    // The ground grid.
    context.setStrokeColor(UIColor.white.withAlphaComponent(0.07).cgColor)
    context.setLineWidth(0.75)
    for step in -5...5 {
      let offset = Double(step) * 0.13
      for (from, to) in [((offset, -0.65), (offset, 0.65)), ((-0.65, offset), (0.65, offset))] {
        context.move(to: view.screen(from.0, from.1, 0).0)
        context.addLine(to: view.screen(to.0, to.1, 0).0)
      }
    }
    context.strokePath()

    // The route's shadow on the ground.
    context.setStrokeColor(UIColor.white.withAlphaComponent(0.1).cgColor)
    context.setLineWidth(1.5)
    context.addLines(between: projected.map(\.ground))
    context.strokePath()

    // Drop lines from the route to the ground, about every 1.5% of the distance.
    context.setStrokeColor(UIColor.white.withAlphaComponent(0.08).cgColor)
    context.setLineWidth(0.75)
    var nextDrop = 0.0
    for (index, point) in points.enumerated() where point.along >= nextDrop {
      nextDrop = point.along + 0.015
      context.move(to: projected[index].ground)
      context.addLine(to: projected[index].point)
    }
    context.strokePath()
  }

  /// The route's segments, farthest first, then the start and finish.
  private func drawRoute(in context: CGContext, projected: [Projected]) {
    // Split where the runner is.
    struct Segment {
      var a: CGPoint
      var b: CGPoint
      var depth: Double
      var run: Bool
    }
    var segments: [Segment] = []
    segments.reserveCapacity(projected.count)
    for index in 1..<points.count {
      let a = points[index - 1]
      let b = points[index]
      let pa = projected[index - 1]
      let pb = projected[index]
      let depth = (pa.depth + pb.depth) / 2
      if b.along <= fraction {
        segments.append(Segment(a: pa.point, b: pb.point, depth: depth, run: true))
      } else if a.along >= fraction {
        segments.append(Segment(a: pa.point, b: pb.point, depth: depth, run: false))
      } else {
        let through = (fraction - a.along) / max(b.along - a.along, 1e-9)
        let split = CGPoint(
          x: pa.point.x + (pb.point.x - pa.point.x) * through, y: pa.point.y + (pb.point.y - pa.point.y) * through)
        segments.append(Segment(a: pa.point, b: split, depth: depth, run: true))
        segments.append(Segment(a: split, b: pb.point, depth: depth, run: false))
      }
    }
    segments.sort { $0.depth > $1.depth }
    let glow = volt.withAlphaComponent(0.28).cgColor
    let ahead = UIColor.white.withAlphaComponent(0.32).cgColor
    for segment in segments {
      if segment.run {
        context.setStrokeColor(glow)
        context.setLineWidth(8)
        context.move(to: segment.a)
        context.addLine(to: segment.b)
        context.strokePath()
        context.setStrokeColor(volt.cgColor)
        context.setLineWidth(3.5)
      } else {
        context.setStrokeColor(ahead)
        context.setLineWidth(2)
      }
      context.move(to: segment.a)
      context.addLine(to: segment.b)
      context.strokePath()
    }

    // Start and finish.
    if let first = projected.first, let last = projected.last {
      ShareRouteMarkers.start(at: first.point, disc: .white, arrow: ink, in: context, radius: 9)
      ShareRouteMarkers.finish(at: last.point, ring: .white, ink: ink, in: context, radius: 10)
    }
  }

  /// The runner, with a pin to the ground under it.
  private func drawRunner(in context: CGContext, view: Projection) {
    if let index = points.firstIndex(where: { $0.along >= fraction }) {
      let b = points[index]
      let a = index > 0 ? points[index - 1] : b
      let through = b.along > a.along ? (fraction - a.along) / (b.along - a.along) : 0
      let here = Point(
        x: a.x + (b.x - a.x) * through, y: a.y + (b.y - a.y) * through, z: a.z + (b.z - a.z) * through,
        along: fraction)
      let runner = view.project(here)
      context.setStrokeColor(volt.withAlphaComponent(0.6).cgColor)
      context.setLineWidth(1.25)
      context.move(to: runner.ground)
      context.addLine(to: runner.point)
      context.strokePath()
      context.setFillColor(volt.withAlphaComponent(0.5).cgColor)
      context.fillEllipse(in: CGRect(x: runner.ground.x - 2.5, y: runner.ground.y - 2.5, width: 5, height: 5))
      context.setFillColor(volt.withAlphaComponent(0.3).cgColor)
      context.fillEllipse(in: CGRect(x: runner.point.x - 14, y: runner.point.y - 14, width: 28, height: 28))
      context.setFillColor(ink.cgColor)
      context.fillEllipse(in: CGRect(x: runner.point.x - 7, y: runner.point.y - 7, width: 14, height: 14))
      context.setFillColor(volt.cgColor)
      context.fillEllipse(in: CGRect(x: runner.point.x - 5, y: runner.point.y - 5, width: 10, height: 10))
    }
  }
}
