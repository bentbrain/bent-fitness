import Foundation
import XCTest

@testable import FitnessRunProgress

final class HalfwayTrackingTests: XCTestCase {
  private let cue = "Halfway. Turn around here if you're retracing your route."

  func testWorkoutDistanceAloneTriggersTheCueOnceEvenWhenASampleSkipsHalfway() {
    var tracking = HalfwayTracking(goalMetres: 5_000)
    XCTAssertNil(tracking.takeCue(at: 2_499))
    XCTAssertEqual(tracking.takeCue(at: 2_508), cue)
    XCTAssertNil(tracking.takeCue(at: 2_509))
  }

  func testDetourCountsOnceTowardTotal() {
    var tracking = HalfwayTracking(goalMetres: 5_000)
    tracking.togglePause(at: 1_900)
    XCTAssertTrue(tracking.paused)
    XCTAssertNil(tracking.takeCue(at: 2_600))
    tracking.togglePause(at: 2_900)
    XCTAssertFalse(tracking.paused)
    XCTAssertNil(tracking.takeCue(at: 2_999))
    XCTAssertEqual(tracking.takeCue(at: 3_000), cue)
    XCTAssertNil(tracking.takeCue(at: 3_001))
  }

  func testLongDetourSpeaksImmediatelyOnResume() {
    var tracking = HalfwayTracking(goalMetres: 5_000)
    tracking.togglePause(at: 2_400)
    XCTAssertNil(tracking.takeCue(at: 3_000))
    tracking.togglePause(at: 3_000)
    XCTAssertEqual(tracking.takeCue(at: 3_000), cue)
  }

  func testBackToBackDetoursAndAStationaryPause() {
    var tracking = HalfwayTracking(goalMetres: 5_000)
    for distance in [500.0, 700, 700, 700, 800, 1_100] {
      tracking.togglePause(at: distance)
    }
    XCTAssertNil(tracking.takeCue(at: 2_749))
    XCTAssertEqual(tracking.takeCue(at: 2_750), cue)
  }

  func testRecoveryPreservesEarlierDetoursCurrentPauseAndSpokenCue() throws {
    var tracking = HalfwayTracking(goalMetres: 5_000)
    tracking.togglePause(at: 500)
    tracking.togglePause(at: 700)
    tracking.togglePause(at: 1_900)
    var recovered = try roundTrip(tracking)
    XCTAssertTrue(recovered.paused)
    XCTAssertNil(recovered.takeCue(at: 2_700))
    recovered.togglePause(at: 2_700)
    XCTAssertNil(recovered.takeCue(at: 2_999))
    XCTAssertEqual(recovered.takeCue(at: 3_000), cue)
    var finished = try roundTrip(recovered)
    XCTAssertNil(finished.takeCue(at: 3_100))
  }

  private func roundTrip(_ tracking: HalfwayTracking) throws -> HalfwayTracking {
    try JSONDecoder().decode(HalfwayTracking.self, from: JSONEncoder().encode(tracking))
  }
}
