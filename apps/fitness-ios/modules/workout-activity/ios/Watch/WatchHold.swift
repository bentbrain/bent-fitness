import Foundation

/// The hold timer for a timed set started on Apple Watch, the same as the
/// iPhone logger's: a 5 second countdown to get into position, then the
/// set's target. Exercises held on each side run left, a pause to switch,
/// then right. Every phase is worked out from the start time, so the timer
/// keeps its place while the Watch screen is off.
struct WatchHold: Equatable, Sendable {
  /// Seconds to get into position before a hold, and to switch sides.
  static let readySeconds: Double = 5

  enum Side: Equatable, Sendable {
    case left
    case right
  }

  enum Phase: Equatable, Sendable {
    case ready(side: Side?, endsAt: Date)
    case hold(side: Side?, startedAt: Date, endsAt: Date)
    case done

    /// "Get ready", "Hold", "Hold left", "Switch to right" and so on, as on iPhone.
    var title: String {
      switch self {
      case .done: "Hold done"
      case .ready(let side, _): side == .right ? "Switch to right" : "Get ready"
      case .hold(let side, _, _): side == .left ? "Hold left" : side == .right ? "Hold right" : "Hold"
      }
    }

    var endsAt: Date? {
      switch self {
      case .ready(_, let endsAt), .hold(_, _, let endsAt): endsAt
      case .done: nil
      }
    }
  }

  let workoutId: String
  let exerciseIndex: Int
  let setIndex: Int
  let startedAt: Date
  /// Target seconds for the only side, or the left side.
  let seconds: Double
  /// Target seconds for the right side, or nil for exercises held once.
  let right: Double?

  private struct Segment {
    let holding: Bool
    let side: Side?
    let start: Date
    let end: Date
  }

  private var segments: [Segment] {
    var list: [Segment] = []
    var at = startedAt
    func add(_ holding: Bool, _ side: Side?, _ length: Double) {
      let end = at.addingTimeInterval(length)
      list.append(Segment(holding: holding, side: side, start: at, end: end))
      at = end
    }
    let first: Side? = right == nil ? nil : .left
    add(false, first, Self.readySeconds)
    add(true, first, seconds)
    if let right {
      add(false, .right, Self.readySeconds)
      add(true, .right, right)
    }
    return list
  }

  /// When the whole hold ends.
  var endsAt: Date { segments.last?.end ?? startedAt }

  func phase(at now: Date) -> Phase {
    guard let segment = segments.first(where: { now < $0.end }) else { return .done }
    return segment.holding
      ? .hold(side: segment.side, startedAt: segment.start, endsAt: segment.end)
      : .ready(side: segment.side, endsAt: segment.end)
  }

  /// The whole seconds held on each side reached by `now`, for a hold stopped
  /// early. A side not reached, or held under a second, is nil and keeps its
  /// value.
  func held(at now: Date) -> (value: Double?, right: Double?) {
    var value: Double?
    var rightValue: Double?
    for segment in segments where segment.holding && segment.start <= now {
      let seconds = (min(now, segment.end).timeIntervalSince(segment.start)).rounded(.down)
      guard seconds > 0 else { continue }
      if segment.side == .right { rightValue = seconds } else { value = seconds }
    }
    return (value, rightValue)
  }

  /// Steps a timed set's seconds to the next multiple of `step`, up or down,
  /// within `minimum...maximum`, so 40 seconds steps to 45 or 30.
  static func steppedSeconds(
    _ value: Double, up: Bool, step: Double = 15, minimum: Double = 15, maximum: Double = 600
  ) -> Double {
    let position = value / step
    let next = up ? (position + 1e-9).rounded(.down) + 1 : (position - 1e-9).rounded(.up) - 1
    return min(maximum, max(minimum, next * step))
  }
}
