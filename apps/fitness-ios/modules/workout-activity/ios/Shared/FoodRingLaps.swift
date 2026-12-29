import Foundation

/// A colour as red, green and blue channels from 0 to 1, for the Food rings'
/// colour maths. FitnessPalette names each one's token and turns it into a
/// SwiftUI colour.
public struct RingRGB: Equatable, Sendable {
  public var red: Double
  public var green: Double
  public var blue: Double

  public init(red: Double, green: Double, blue: Double) {
    self.red = red
    self.green = green
    self.blue = blue
  }

  /// A colour written as 0xRRGGBB.
  public init(hex: UInt32) {
    self.init(
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255)
  }

  /// The colour as #rrggbb.
  public var hex: String {
    let byte = { (value: Double) in Int((min(max(value, 0), 1) * 255).rounded()) }
    return String(format: "#%02x%02x%02x", byte(red), byte(green), byte(blue))
  }

  /// The colour rounded to whole 8-bit channels, as the app's #rrggbb colours are.
  var rounded: RingRGB {
    let channel = { (value: Double) in (min(max(value, 0), 1) * 255).rounded() / 255 }
    return RingRGB(red: channel(red), green: channel(green), blue: channel(blue))
  }

  /// `t` of the way from this colour to `other`.
  func mix(_ other: RingRGB, _ t: Double) -> RingRGB {
    RingRGB(
      red: red + (other.red - red) * t,
      green: green + (other.green - green) * t,
      blue: blue + (other.blue - blue) * t)
  }

  /// `top` laid over this colour: multiplied in light mode, screened in dark mode.
  func blend(_ top: RingRGB, dark: Bool) -> RingRGB {
    let each = { (a: Double, b: Double) in dark ? 1 - (1 - a) * (1 - b) : a * b }
    return RingRGB(red: each(red, top.red), green: each(green, top.green), blue: each(blue, top.blue))
  }
}

/// How the Food rings draw, following packages/fitness-contracts
/// food-rings `ringLaps` and `foodRingTracks`, so the widget's rings match
/// the app's. FoodRingLapsTests checks the results against that module's.
public enum FoodRingLaps {
  /// A short arc of the ring, in degrees clockwise from 12 o'clock, and its colour.
  public struct Arc: Equatable, Sendable {
    public var from: Double
    public var to: Double
    public var colour: RingRGB
  }

  /// A round end at `angle` degrees clockwise from 12 o'clock, and its colour.
  public struct Cap: Equatable, Sendable {
    public var angle: Double
    public var colour: RingRGB
  }

  public struct Laps: Equatable, Sendable {
    /// The start's round end, drawn under the arcs while the ring is short of one lap.
    public var start: Cap?
    /// The ring as short arcs, each in the colour of every lap over it, blended.
    public var arcs: [Arc]
    /// The round end of each lap short of a full lap, in lap order, drawn over the arcs.
    public var ends: [Cap]
    /// Whether the ratio runs past the laps drawn.
    public var beyond: Bool
  }

  /// A ring's centre-line radius and stroke width.
  public struct Track: Equatable, Sendable {
    public var radius: Double
    public var width: Double
  }

  /// The most laps a Food ring draws.
  public static let maxLaps = 4.0
  /// How far each lap's start sits from its colour toward the page.
  static let startPaleness = 0.73
  /// The curve each lap's colour follows from its pale start to its tip.
  static let fadeCurve = 2.73
  /// The degrees each arc covers.
  static let arcDegrees = 1.5
  /// Each arc runs this far under the next, so no seam shows between them.
  static let arcOverlap = 0.6

  /// How a ring draws `ratio` of its target in `colour`, fading from `fade`,
  /// the colour behind it. Each lap fades from a pale start to full colour at
  /// its round end, and laps blend where they overlap: multiplied in light
  /// mode and screened in dark mode.
  public static func laps(ratio: Double, colour: RingRGB, fade: RingRGB, dark: Bool) -> Laps {
    let total = min(max(ratio, 0), maxLaps)
    let beyond = ratio > maxLaps
    var laps: [Double] = []
    var left = total
    while left > 1e-6 {
      laps.append(min(left, 1) * 360)
      left -= 1
    }
    guard let end = laps.first else { return Laps(start: nil, arcs: [], ends: [], beyond: beyond) }
    let pale = colour.mix(fade, startPaleness)
    func lapColour(_ lap: Int, _ angle: Double) -> RingRGB {
      FoodRingLaps.shade(colour: colour, fade: fade, at: angle / laps[lap])
    }
    // The colour at `angle` of every lap up to `last` that reaches it, blended in lap order.
    func at(_ angle: Double, last: Int) -> RingRGB {
      var blended: RingRGB?
      for lap in 0...last where angle <= laps[lap] + 1e-9 {
        let own = lapColour(lap, angle)
        blended = blended.map { $0.blend(own, dark: dark) } ?? own
      }
      return (blended ?? pale).rounded
    }
    var arcs: [Arc] = []
    var from = 0.0
    while from < end - 1e-9 {
      let to = min(from + arcDegrees, end)
      arcs.append(Arc(from: from, to: min(to + arcOverlap, end), colour: at((from + to) / 2, last: laps.count - 1)))
      from += arcDegrees
    }
    let start = laps.count == 1 && end < 359.9 ? Cap(angle: 0, colour: lapColour(0, 0).rounded) : nil
    let ends = laps.enumerated().compactMap { lap, sweep in
      sweep < 359.9 ? Cap(angle: sweep, colour: at(sweep - 0.01, last: lap)) : nil
    }
    return Laps(start: start, arcs: arcs, ends: ends, beyond: beyond)
  }

  /// A lap's colour `fraction` of the way from its pale start to its tip.
  public static func shade(colour: RingRGB, fade: RingRGB, at fraction: Double) -> RingRGB {
    colour.mix(fade, startPaleness).mix(colour, pow(min(1, max(0, fraction)), fadeCurve))
  }

  /// The calorie (outer) and protein (inner) rings in a square `size` across.
  /// In a 200-unit box the calorie ring is 17 units wide, touching a circle of
  /// radius 96; the protein ring is 0.85 times as wide, inside a gap of 0.35
  /// times the calorie ring's width, at least 4 units.
  public static func tracks(size: Double) -> (outer: Track, inner: Track) {
    let scale = size / 200
    let width = 17.0
    let gap = max(4, width * 0.35)
    let outer = 96 - width / 2
    let inner = outer - width - gap
    return (
      Track(radius: outer * scale, width: width * scale),
      Track(radius: inner * scale, width: width * 0.85 * scale)
    )
  }

  /// The Food widget's `count` rings in a square `size` across, outermost
  /// first. In a 200-unit box the rings touch a circle of radius 96 with gaps
  /// of 4 units; they share 88 units, at most 20 each. A ring alone is 30 wide.
  public static func dial(size: Double, count: Int) -> [Track] {
    guard count > 0 else { return [] }
    let scale = size / 200
    let gap = 4.0
    let width = count == 1 ? 30 : min(20, (88 - gap * Double(count - 1)) / Double(count))
    return (0..<count).map { index in
      Track(radius: (96 - width / 2 - Double(index) * (width + gap)) * scale, width: width * scale)
    }
  }
}
