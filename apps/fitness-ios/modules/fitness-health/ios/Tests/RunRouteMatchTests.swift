import XCTest
@testable import FitnessHealthCore

final class RunRouteMatchTests: XCTestCase {
  private let start = Date(timeIntervalSince1970: 1_796_000_000)

  private func candidate(_ offset: TimeInterval, seconds: Double = 1500, metres: Double? = 5400)
    -> RunRouteMatch.Candidate
  {
    RunRouteMatch.Candidate(start: start.addingTimeInterval(offset), seconds: seconds, metres: metres)
  }

  func testOnlyAWorkoutStartingWithinASecondMatches() {
    XCTAssertEqual(RunRouteMatch.pick([candidate(0.6)], start: start, seconds: 1500, metres: 5400), 0)
    XCTAssertEqual(RunRouteMatch.pick([candidate(-1)], start: start, seconds: 1500, metres: 5400), 0)
    XCTAssertNil(RunRouteMatch.pick([candidate(1.5)], start: start, seconds: 1500, metres: 5400))
    XCTAssertNil(RunRouteMatch.pick([], start: start, seconds: 1500, metres: 5400))
  }

  func testTwoAtTheSameStartAreToldApartByTimeAndDistance() {
    let walk = candidate(0, seconds: 600, metres: 1000)
    let run = candidate(0.2, seconds: 1490, metres: 5380)
    XCTAssertEqual(RunRouteMatch.pick([walk, run], start: start, seconds: 1500, metres: 5400), 1)
    // Moving time alone decides when the run has no distance.
    XCTAssertEqual(RunRouteMatch.pick([walk, run], start: start, seconds: 1500, metres: nil), 1)
  }

  func testTheWorkoutsOwnDistanceTellsApartTwoThatStartTogetherAndLastAsLong() {
    // A run logged by hand as 5 km matched two Health workouts that started
    // together and lasted as long: 4.8 km and 5.2 km. On the run's own
    // distance they tie, so no map shows.
    let shorter = candidate(0, metres: 4800)
    let longer = candidate(0.3, metres: 5200)
    XCTAssertNil(RunRouteMatch.pick([shorter, longer], start: start, seconds: 1500, metres: 5000))
    // The workout's total distance from its details picks one.
    XCTAssertEqual(RunRouteMatch.pick([shorter, longer], start: start, seconds: 1500, metres: 5200), 1)
    XCTAssertEqual(RunRouteMatch.pick([shorter, longer], start: start, seconds: 1500, metres: 4800), 0)
  }

  func testNoMapWhenTheTieCannotBeBroken() {
    let twins = [candidate(0), candidate(0.5)]
    XCTAssertNil(RunRouteMatch.pick(twins, start: start, seconds: 1500, metres: 5400))
    // Nothing to compare them by.
    XCTAssertNil(
      RunRouteMatch.pick([candidate(0, seconds: 600), candidate(0)], start: start, seconds: nil, metres: nil))
  }

  func testAWorkoutThatDiffersFromTheRunIsNotItsRoute() {
    // Another app's workout left in Health after the run's own was removed.
    XCTAssertNil(RunRouteMatch.pick([candidate(0, seconds: 1800, metres: 6200)], start: start, seconds: 1500, metres: 5400))
    XCTAssertNil(RunRouteMatch.pick([candidate(0, seconds: 1500, metres: 4000)], start: start, seconds: 1500, metres: 5400))
    // Small differences between recordings still match.
    XCTAssertEqual(RunRouteMatch.pick([candidate(0, seconds: 1530, metres: 5450)], start: start, seconds: 1500, metres: 5400), 0)
  }
}
