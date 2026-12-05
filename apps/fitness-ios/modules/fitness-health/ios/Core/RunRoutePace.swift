import Foundation

/// How fast each stretch of a route was run, and where along it a moment of the run sits. The map
/// colours each segment by its pace and puts the scrubbed moment on the route. Everything here works
/// on distances and times along the route, never on coordinates.
public enum RunRoutePace {
  /// Paces slower or faster than these, in seconds a kilometre, are GPS noise or standing still.
  public static let plausible: ClosedRange<Double> = 120...1200

  /// Metres run by each point, counting from the first.
  public static func cumulative(_ steps: [Double]) -> [Double] {
    var total = 0.0
    return steps.enumerated().map { index, step in
      if index > 0 { total += max(0, step) }
      return total
    }
  }

  /// The pace of the segment ending at each point (nil for the first point, and where the pace isn't
  /// plausible), in seconds a kilometre, measured over `window` metres centred on the segment so a
  /// single noisy fix doesn't paint a stripe.
  public static func paces(metres: [Double], seconds: [Double], window: Double = 80) -> [Double?] {
    guard metres.count == seconds.count, metres.count >= 2 else { return metres.map { _ in nil } }
    var result: [Double?] = [nil]
    for index in 1..<metres.count {
      let middle = (metres[index - 1] + metres[index]) / 2
      var low = index - 1
      while low > 0, middle - metres[low] < window / 2 { low -= 1 }
      var high = index
      while high < metres.count - 1, metres[high] - middle < window / 2 { high += 1 }
      let distance = metres[high] - metres[low]
      let time = seconds[high] - seconds[low]
      guard distance > 1, time > 0 else {
        result.append(nil)
        continue
      }
      let pace = time / distance * 1000
      result.append(plausible.contains(pace) ? pace : nil)
    }
    return result
  }

  /// Where a pace sits on the colour ramp: 0 at `slow` or slower, 1 at `fast` or faster.
  public static func position(_ pace: Double, fast: Double, slow: Double) -> Double {
    guard slow > fast else { return 0.5 }
    return min(1, max(0, (slow - pace) / (slow - fast)))
  }

  /// The segment `fraction` of the way along the route, and how far through it: the point is
  /// between `index - 1` and `index`, at `through` from 0 to 1. Nil for a route without length.
  public static func locate(_ fraction: Double, metres: [Double]) -> (index: Int, through: Double)? {
    guard metres.count >= 2, let total = metres.last, total > 0 else { return nil }
    let target = min(1, max(0, fraction)) * total
    for index in 1..<metres.count where metres[index] >= target {
      let span = metres[index] - metres[index - 1]
      return (index, span > 0 ? (target - metres[index - 1]) / span : 1)
    }
    return (metres.count - 1, 1)
  }
}
