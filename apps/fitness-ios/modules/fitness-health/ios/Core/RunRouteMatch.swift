import Foundation

/// Finds the Apple Health workout a run's details came from, so the iPhone
/// can draw its route. Only a running workout that started within a second
/// of the run's start counts. When more than one does, the closest in moving
/// time and distance wins; when that still doesn't single one out, or the
/// workout's moving time or distance differs from the run's by more than
/// 5%, there is no match, and the screen draws no map rather than a guessed
/// one.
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
  /// How far a workout's moving time or distance may be from the run's, as a share.
  public static let mismatchTolerance = 0.05

  /// The index of the one candidate that matches, or nil.
  public static func pick(_ candidates: [Candidate], start: Date, seconds: Double?, metres: Double?) -> Int? {
    let near = candidates.indices.filter { abs(candidates[$0].start.timeIntervalSince(start)) <= startTolerance }
    // Relative differences, so a second and a metre weigh alike at any length.
    func differences(_ index: Int) -> [Double] {
      var found: [Double] = []
      if let seconds, seconds > 0 { found.append(abs(candidates[index].seconds - seconds) / seconds) }
      if let metres, metres > 0, let recorded = candidates[index].metres { found.append(abs(recorded - metres) / metres) }
      return found
    }
    // A workout that differs materially from the run is another workout.
    let close = near.filter { differences($0).allSatisfy { $0 <= mismatchTolerance } }
    if close.count <= 1 { return close.first }
    let scored = close.compactMap { index -> (index: Int, score: Double)? in
      let found = differences(index)
      return found.isEmpty ? nil : (index, found.reduce(0, +))
    }
    .sorted { $0.score < $1.score }
    guard scored.count == close.count, let best = scored.first else { return nil }
    if scored.count > 1, scored[1].score - best.score < 1e-6 { return nil }
    return best.index
  }
}
