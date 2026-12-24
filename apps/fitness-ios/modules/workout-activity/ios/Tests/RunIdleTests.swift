import Foundation
import XCTest

@testable import FitnessRunProgress

final class RunIdleTests: XCTestCase {
  private let start = Date(timeIntervalSince1970: 10_000)

  private func at(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

  /// A 10 minute run at 3 m/s, sampled every second, that then stands still.
  private func finishedRun() -> RunIdle {
    var idle = RunIdle()
    for second in 0...600 { idle.record(at: at(Double(second)), metres: Double(second) * 3) }
    return idle
  }

  func testAsksFiveMinutesAfterTheLastMovementOnceTheStepsAreComplete() {
    var idle = finishedRun()
    for second in 601...899 {
      idle.record(at: at(Double(second)), metres: 1800)
      XCTAssertFalse(idle.takeReminder(at: at(Double(second)), stepsLeft: false, paused: false))
    }
    XCTAssertEqual(idle.stop, RunIdle.Stop(date: at(600), metres: 1800))
    XCTAssertTrue(idle.takeReminder(at: at(900), stepsLeft: false, paused: false))
    XCTAssertTrue(idle.asking)
    XCTAssertEqual(idle.earlierEnd(at: at(900)), RunIdle.Stop(date: at(600), metres: 1800))
  }

  func testWaitsTenMinutesWithStepsLeftOrWhilePaused() {
    for (stepsLeft, paused) in [(true, false), (false, true)] {
      var idle = finishedRun()
      XCTAssertFalse(idle.takeReminder(at: at(1199), stepsLeft: stepsLeft, paused: paused))
      XCTAssertTrue(idle.takeReminder(at: at(1200), stepsLeft: stepsLeft, paused: paused))
    }
  }

  func testRemindsTwiceAtMost() {
    var idle = finishedRun()
    XCTAssertTrue(idle.takeReminder(at: at(900), stepsLeft: false, paused: false))
    XCTAssertFalse(idle.takeReminder(at: at(1499), stepsLeft: false, paused: false))
    XCTAssertTrue(idle.takeReminder(at: at(1500), stepsLeft: false, paused: false))
    XCTAssertFalse(idle.takeReminder(at: at(9000), stepsLeft: false, paused: false))
  }

  func testStepsAroundTheHouseDoNotMoveTheEnd() {
    var idle = finishedRun()
    // 20 metres a minute, starting two minutes after the run.
    for second in 601...1200 {
      idle.record(at: at(Double(second)), metres: 1800 + Double(max(0, second - 720)) / 3)
    }
    XCTAssertEqual(idle.stop, RunIdle.Stop(date: at(600), metres: 1800))
  }

  func testASlowUphillWalkCountsAsMoving() {
    var idle = finishedRun()
    // 2.5 km/h for 12 minutes.
    for second in 601...1320 {
      idle.record(at: at(Double(second)), metres: 1800 + Double(second - 600) * 2.5 / 3.6)
      XCTAssertFalse(idle.takeReminder(at: at(Double(second)), stepsLeft: false, paused: false))
    }
    XCTAssertNil(idle.earlierEnd(at: at(1320)))
  }

  func testWalkingOnCountsAsMovingAndClosesTheQuestion() {
    var idle = finishedRun()
    XCTAssertTrue(idle.takeReminder(at: at(900), stepsLeft: false, paused: false))
    for second in 901...1000 { idle.record(at: at(Double(second)), metres: 1800 + Double(second - 900) * 1.4) }
    XCTAssertFalse(idle.asking)
    XCTAssertNil(idle.earlierEnd(at: at(1000)))
    XCTAssertFalse(idle.takeReminder(at: at(1100), stepsLeft: false, paused: false))
  }

  func testStillRunningEndsTheRemindersButKeepsTheEarlierEnd() {
    var idle = finishedRun()
    XCTAssertTrue(idle.takeReminder(at: at(900), stepsLeft: false, paused: false))
    idle.keepRunning()
    XCTAssertFalse(idle.asking)
    XCTAssertFalse(idle.takeReminder(at: at(5000), stepsLeft: false, paused: false))
    XCTAssertEqual(idle.earlierEnd(at: at(5000))?.date, at(600))
  }

  func testAPauseIsTheEarliestEndOffered() {
    var idle = finishedRun()
    idle.restart(at: at(660), metres: 1800)
    XCTAssertEqual(idle.earlierEnd(at: at(2000))?.date, at(660))
  }

  func testNeverAsksBeforeTheRunnerMoves() {
    var idle = RunIdle()
    for second in 0...2000 { idle.record(at: at(Double(second)), metres: 0) }
    idle.restart(at: at(2000), metres: 0)
    XCTAssertFalse(idle.takeReminder(at: at(4000), stepsLeft: true, paused: false))
    XCTAssertNil(idle.earlierEnd(at: at(4000)))
  }

  func testARecoveredRunKeepsItsLastMovement() throws {
    let data = try JSONEncoder().encode(finishedRun())
    var idle = try JSONDecoder().decode(RunIdle.self, from: data)
    idle.record(at: at(900), metres: 1800)
    XCTAssertEqual(idle.stop?.date, at(600))
    XCTAssertTrue(idle.takeReminder(at: at(900), stepsLeft: false, paused: false))
  }

  func testAnEarlierEndCutsTheStepItFallsInAndDropsLaterOnes() {
    var progress = RunProgress()
    progress.beginRecording(at: at(0))
    progress.advance(at: at(300), seconds: 300, metres: 900, ending: .targetReached)
    progress.advance(at: at(900), seconds: 900, metres: 1820, ending: .targetReached)
    progress.advance(at: at(1200), seconds: 1200, metres: 1840, ending: .targetReached)

    progress.trim(to: at(600), metres: 1800) { $0.timeIntervalSince(self.start) }

    XCTAssertEqual(progress.segments.map(\.index), [0, 1])
    XCTAssertEqual(progress.segments.map(\.seconds), [300, 300])
    XCTAssertEqual(progress.segments.map(\.metres), [900, 900])
    XCTAssertEqual(progress.segments.map(\.ending), [.targetReached, .runEnded])
    XCTAssertEqual(progress.segments.last?.interval.end, at(600))
  }
}
