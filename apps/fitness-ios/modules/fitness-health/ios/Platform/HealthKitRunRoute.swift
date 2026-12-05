import CoreLocation
import Foundation
import HealthKit

/// The route of a run, read from Apple Health to draw on this iPhone. The
/// coordinates stay in the app's memory while the map shows: they are never
/// sent, stored or logged.
extension HealthKitSource {
  /// The route of the running workout that started at `start`, or nil when
  /// no single workout matches (`RunRouteMatch`) or Health gives the app no
  /// route for it, as when route access wasn't allowed.
  func runRoute(start: Date, seconds: Double?, metres: Double?) async throws -> [CLLocationCoordinate2D]? {
    let window = HKQuery.predicateForSamples(
      withStart: start.addingTimeInterval(-RunRouteMatch.startTolerance),
      end: start.addingTimeInterval(RunRouteMatch.startTolerance + 0.001), options: .strictStartDate)
    let running = NSCompoundPredicate(andPredicateWithSubpredicates: [
      window, HKQuery.predicateForWorkouts(with: .running),
    ])
    let workouts = try await query(HealthTypes.workouts, running).compactMap { $0 as? HKWorkout }
      .filter { $0.workoutActivityType == .running }
    let candidates = workouts.map {
      RunRouteMatch.Candidate(
        start: $0.startDate, seconds: $0.duration,
        metres: $0.statistics(for: HealthTypes.distance)?.sumQuantity()?.doubleValue(for: .meter()))
    }
    guard let index = RunRouteMatch.pick(candidates, start: start, seconds: seconds, metres: metres) else { return nil }
    let coordinates = try await routeLocations(of: workouts[index])
      .filter { $0.horizontalAccuracy >= 0 && $0.horizontalAccuracy <= 50 }
      .map(\.coordinate)
    return coordinates.count >= 2 ? coordinates : nil
  }
}
