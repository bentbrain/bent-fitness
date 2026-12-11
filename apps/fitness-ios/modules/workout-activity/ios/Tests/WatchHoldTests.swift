import Foundation
import XCTest

@testable import FitnessRunProgress

final class WatchHoldTests: XCTestCase {
  private let start = Date(timeIntervalSince1970: 1_000)

  private func hold(_ seconds: Double, right: Double? = nil) -> WatchHold {
    WatchHold(workoutId: "w", exerciseIndex: 0, setIndex: 0, startedAt: start, seconds: seconds, right: right)
  }

  private func titles(_ hold: WatchHold, at offsets: [Double]) -> [String] {
    offsets.map { hold.phase(at: start.addingTimeInterval($0)).title }
  }

  func testHoldOnceCountsInThenHolds() {
    let plank = hold(30)
    XCTAssertEqual(titles(plank, at: [0, 4.9, 5, 34.9, 35]), ["Get ready", "Get ready", "Hold", "Hold", "Hold done"])
    XCTAssertEqual(plank.endsAt, start.addingTimeInterval(35))
    XCTAssertEqual(plank.phase(at: start.addingTimeInterval(10)).endsAt, start.addingTimeInterval(35))
  }

  func testEachSideHoldsLeftSwitchesThenRight() {
    let sidePlank = hold(20, right: 25)
    XCTAssertEqual(
      titles(sidePlank, at: [0, 5, 25, 30, 54.9, 55]),
      ["Get ready", "Hold left", "Switch to right", "Hold right", "Hold right", "Hold done"]
    )
  }

  func testStoppingEarlyKeepsWholeSecondsOfEachSideReached() {
    let sidePlank = hold(20, right: 25)
    XCTAssertTrue(sidePlank.held(at: start.addingTimeInterval(3)) == (nil, nil))
    XCTAssertTrue(sidePlank.held(at: start.addingTimeInterval(17.8)) == (12, nil))
    XCTAssertTrue(sidePlank.held(at: start.addingTimeInterval(27)) == (20, nil))
    XCTAssertTrue(sidePlank.held(at: start.addingTimeInterval(40.5)) == (20, 10))
  }

  func testSecondsStepToTheNextQuarterMinute() {
    XCTAssertEqual(WatchHold.steppedSeconds(30, up: true), 45)
    XCTAssertEqual(WatchHold.steppedSeconds(40, up: true), 45)
    XCTAssertEqual(WatchHold.steppedSeconds(40, up: false), 30)
    XCTAssertEqual(WatchHold.steppedSeconds(45, up: false), 30)
    XCTAssertEqual(WatchHold.steppedSeconds(0, up: true), 15)
    XCTAssertEqual(WatchHold.steppedSeconds(10, up: false), 15)
    XCTAssertEqual(WatchHold.steppedSeconds(600, up: true), 600)
    XCTAssertEqual(WatchHold.steppedSeconds(22.5, up: true), 30)
  }
}
