import Foundation

/// Finds the Apple Health workout a run's details came from, so the iPhone
/// can draw its route. Only a running workout that started within a second
/// of the run's start counts. When more than one does, the closest in moving
/// time and distance wins; when that still doesn't single one out, there is
/// no match, and the screen draws no map rather than a guessed one.
public enum RunRouteMatch {
  public struct Candidate: Sendable, Equatable {
    public var start: Date
    public var seconds: Double
    public var metres: Double?
    public init(start: Date, seconds: Double, metres: Double?) {
      self.start = start
      self.seconds = seconds
      self.metres = metres
    }
  }

  /// How far a workout's start may be from the run's.
  public static let startTolerance: TimeInterval = 1

  /// The index of the one candidate that matches, or nil.
  public static func pick(_ candidates: [Candidate], start: Date, seconds: Double?, metres: Double?) -> Int? {
    let near = candidates.indices.filter { abs(candidates[$0].start.timeIntervalSince(start)) <= startTolerance }
    if near.count <= 1 { return near.first }
    // Relative differences, so a second and a metre weigh alike at any length.
    func score(_ index: Int) -> Double? {
      var total = 0.0
      var known = false
      if let seconds, seconds > 0 {
        total += abs(candidates[index].seconds - seconds) / seconds
        known = true
      }
      if let metres, metres > 0, let found = candidates[index].metres {
        total += abs(found - metres) / metres
        known = true
      }
      return known ? total : nil
    }
    let scored = near.compactMap { index in score(index).map { (index: index, score: $0) } }
      .sorted { $0.score < $1.score }
    guard scored.count == near.count, let best = scored.first else { return nil }
    if scored.count > 1, scored[1].score - best.score < 1e-6 { return nil }
    return best.index
  }
}
