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

  func testOnlyDistanceRunsUseThePlannedDistance() {
    let time = RunPlan.Step(name: "Run", metric: .time, target: 1_800, pace: nil)
    let distance = RunPlan.Step(name: "Run", metric: .distance, target: 5_000, pace: nil)
    XCTAssertNil(HalfwayTracking(plan: plan([time], distance: 5_000))?.goalMetres)
    XCTAssertNotNil(HalfwayTracking(plan: plan([time, distance], distance: nil)))
    XCTAssertEqual(HalfwayTracking(plan: plan([distance], distance: 5_000))?.goalMetres, 5_000)
    XCTAssertNil(HalfwayTracking(plan: plan([distance], distance: nil)))
  }

  func testTimedRunWithADetourTurnsAroundToFinishAtTheStart() {
    // 30 minutes at 3 m/s with a 3-minute detour: 13.5 minutes of route each way.
    let steps = [RunPlan.Step(name: "Run", metric: .time, target: 1_800, pace: nil)]
    let turnaround = simulate(steps, speeds: ["Run": 3], detour: 300...480)
    XCTAssertEqual(turnaround?.seconds, 990)
  }

  func testWaitingAtTheStartKeepsTheCueForTheTurnaround() {
    let steps = [RunPlan.Step(name: "Run", metric: .time, target: 1_800, pace: nil)]
    var tracking = HalfwayTracking(plan: plan(steps, distance: nil))!
    var progress = RunProgress()
    progress.beginRecording(at: Date(timeIntervalSince1970: 0))
    for second in stride(from: 1.0, through: 60, by: 1) {
      let left = progress.metresLeft(steps, seconds: second, metres: 0)
      XCTAssertNil(tracking.takeCue(at: 0, metresLeft: left))
    }
    var cueAt: Double?
    for second in stride(from: 61.0, through: 1_800, by: 1) where cueAt == nil {
      let metres = (second - 60) * 3
      let left = progress.metresLeft(steps, seconds: second, metres: metres)
      if tracking.takeCue(at: metres, metresLeft: left) != nil { cueAt = second }
    }
    XCTAssertNotNil(cueAt)
  }

  func testIntervalsPredictEachStepFromItsOwnPace() {
    let sprint = RunPlan.Step(name: "Sprint", metric: .time, target: 600, pace: nil)
    let recover = RunPlan.Step(name: "Recover", metric: .time, target: 120, pace: nil)
    let steps = [RunPlan.Step(name: "Warm up", metric: .time, target: 600, pace: nil)]
      + Array(repeating: [sprint, recover], count: 4).flatMap { $0 }
      + [RunPlan.Step(name: "Cool down", metric: .time, target: 600, pace: nil)]
    // The cool-down has no history or target, so it takes the slowest pace so far.
    let speeds = ["Warm up": 2.5, "Sprint": 4, "Recover": 2, "Cool down": 2]
    let total = 600 * 2.5 + 4 * (600 * 4 + 120 * 2) + 600 * 2
    let turnaround = simulate(steps, speeds: speeds)
    XCTAssertEqual(turnaround?.metres ?? 0, total / 2, accuracy: 4)
  }

  func testTargetPaceAndStandingRestsGuideUnmeasuredSteps() {
    let steps = [
      RunPlan.Step(name: "Run", metric: .time, target: 600, pace: nil),
      RunPlan.Step(name: "Rest", metric: .time, target: 120, pace: nil),
      RunPlan.Step(name: "Tempo", metric: .time, target: 600, pace: .init(fast: 240, slow: 260)),
      RunPlan.Step(name: "Easy", metric: .time, target: 600, pace: nil),
      RunPlan.Step(name: "Finish", metric: .distance, target: 400, pace: nil),
    ]
    var progress = RunProgress()
    progress.beginRecording(at: Date(timeIntervalSince1970: 0))
    progress.advance(at: Date(timeIntervalSince1970: 600), seconds: 600, metres: 1_800, ending: .targetReached)
    // A standing rest is too short to set the fallback pace.
    let left = progress.metresLeft(steps, seconds: 660, metres: 1_810)
    let rest = 60 * 10.0 / 60
    XCTAssertEqual(left ?? 0, rest + 600 * 4 + 600 * 3 + 400, accuracy: 0.01)
    XCTAssertNil(RunProgress().metresLeft(Array(steps.dropFirst(3)), seconds: 10, metres: 20))
  }

  private func plan(_ steps: [RunPlan.Step], distance: Int?) -> RunPlan {
    RunPlan(
      scope: "", voiceScope: nil, day: "", expiresAt: 0, distanceGoalMetres: distance,
      run: RunPlan.Workout(name: "Run", steps: steps), planSessionId: nil, label: nil, watchSpeech: nil)
  }

  /// Runs each step at a steady speed, one sample a second, and returns where the cue plays.
  private func simulate(
    _ steps: [RunPlan.Step], speeds: [String: Double], detour: ClosedRange<Double>? = nil
  ) -> (seconds: Double, metres: Double)? {
    var tracking = HalfwayTracking(plan: plan(steps, distance: nil))!
    var progress = RunProgress()
    progress.beginRecording(at: Date(timeIntervalSince1970: 0))
    var metres = 0.0
    for second in 1...steps.reduce(0, { $0 + $1.target }) {
      let seconds = Double(second)
      metres += speeds[steps[progress.index].name]!
      if seconds == detour?.lowerBound || seconds == detour?.upperBound { tracking.togglePause(at: metres) }
      let left = tracking.metresLeft(at: metres, estimate: progress.metresLeft(steps, seconds: seconds, metres: metres))
      if tracking.takeCue(at: metres, metresLeft: left) != nil { return (seconds, metres) }
      if progress.remaining(steps[progress.index], seconds: seconds, metres: metres) <= 0 {
        progress.advance(
          at: Date(timeIntervalSince1970: seconds), seconds: seconds, metres: metres, ending: .targetReached)
      }
    }
    return nil
  }

  private func roundTrip(_ tracking: HalfwayTracking) throws -> HalfwayTracking {
    try JSONDecoder().decode(HalfwayTracking.self, from: JSONEncoder().encode(tracking))
  }
}

private extension HalfwayTracking {
  mutating func takeCue(at metres: Double) -> String? {
    takeCue(at: metres, metresLeft: metresLeft(at: metres, estimate: nil))
  }
}
