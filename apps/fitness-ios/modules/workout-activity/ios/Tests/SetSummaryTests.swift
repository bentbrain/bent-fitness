import XCTest

@testable import FitnessRunProgress

final class SetSummaryTests: XCTestCase {
  private func target(timed: Bool = false, side: Bool = false) -> WorkoutSnapshot.SetTarget {
    .init(exerciseIndex: 0, setIndex: 0, count: 3, name: "Row", value: 10, side: side,
          right: nil, timed: timed, weight: nil)
  }

  func testEditedReps() {
    XCTAssertEqual(target().amountLabel(value: 1, right: 0), "1 rep")
    XCTAssertEqual(target(side: true).amountLabel(value: 8, right: 8), "8 reps each")
    XCTAssertEqual(target(side: true).amountLabel(value: 8, right: 7), "L 8 reps · R 7 reps")
  }

  func testUnequalHolds() {
    XCTAssertEqual(target(timed: true, side: true).amountLabel(value: 18, right: 25), "L 18 s · R 25 s")
  }
}
