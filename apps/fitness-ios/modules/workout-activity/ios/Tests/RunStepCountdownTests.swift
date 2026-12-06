import Foundation
import XCTest

@testable import FitnessRunProgress

final class RunStepCountdownTests: XCTestCase {
  /// Runs time steps of the given lengths on the Watch's half-second clock and
  /// records each cue the way the run plays it, with the pause-adjusted time.
  /// The run pauses at each time in `pauses` and speaks the announcements in `spoken`.
  private func cues(_ lengths: [Double], pauses: Set<Double> = [], spoken: [Double: String] = [:]) -> [String] {
    func at(_ time: Double) -> String { String(format: "%g", time) }
    var countdown = RunStepCountdown()
    var cues = ["0: Step 1"]
    var index = 0
    var stepStart = 0.0
    var time = 0.0
    while index < lengths.count {
      time += 0.5
      let elapsed = time - stepStart
      let left = lengths[index] - elapsed
      if left <= 0 {
        let announced = countdown.spokeNext(during: index)
        index += 1
        stepStart = time
        if index == lengths.count {
          cues.append("\(at(time)): Run steps complete")
        } else {
          cues.append(announced ? "\(at(time)): change" : "\(at(time)): Step \(index + 1)")
        }
        continue
      }
      if let text = spoken[time] {
        countdown.spoke(text, at: time)
        cues.append("\(at(time)): \(text)")
      }
      let hasNext = index + 1 < lengths.count
      for event in countdown.update(index: index, elapsed: elapsed, secondsLeft: left, hasNext: hasNext, at: time) {
        switch event {
        case .announceNext:
          countdown.spokeNextStep()
          cues.append("\(at(time)): Next: Step \(index + 2)")
        case .tap(let seconds): cues.append("\(at(time)): \(seconds)")
        }
      }
      if pauses.contains(time) {
        countdown.pause()
        cues.append("\(at(time)): paused")
      }
    }
    return cues
  }

  func testAnnouncesTheNextStepBeforeTheChangeAndCountsDown() {
    XCTAssertEqual(cues([60, 30]), [
      "0: Step 1",
      "45: Next: Step 2", "57: 3", "58: 2", "59: 1", "60: change",
      // The last step counts down too, with no next step to announce.
      "87: 3", "88: 2", "89: 1", "90: Run steps complete",
    ])
  }

  func testPauseAfterTheAnnouncementPlaysItAgainOnResuming() {
    XCTAssertEqual(cues([60, 30], pauses: [50]), [
      "0: Step 1",
      "45: Next: Step 2", "50: paused", "50.5: Next: Step 2", "57: 3", "58: 2", "59: 1", "60: change",
      "87: 3", "88: 2", "89: 1", "90: Run steps complete",
    ])
  }

  func testPauseTooCloseToTheChangeAnnouncesTheNextStepAtTheChange() {
    XCTAssertEqual(cues([60, 30], pauses: [54]), [
      "0: Step 1",
      "45: Next: Step 2", "54: paused", "57: 3", "58: 2", "59: 1", "60: Step 2",
      "87: 3", "88: 2", "89: 1", "90: Run steps complete",
    ])
  }

  func testPauseDuringTheCountdownCarriesOnWithoutRepeatingATap() {
    XCTAssertEqual(cues([60, 30], pauses: [57.5]), [
      "0: Step 1",
      "45: Next: Step 2", "57: 3", "57.5: paused", "58: 2", "59: 1", "60: Step 2",
      "87: 3", "88: 2", "89: 1", "90: Run steps complete",
    ])
  }

  func testShortStepsMoveOrLeaveTheAnnouncementForTheChange() {
    // 25 seconds: the next step is announced halfway through.
    XCTAssertEqual(cues([25, 30]).prefix(6), ["0: Step 1", "12.5: Next: Step 2", "22: 3", "23: 2", "24: 1", "25: change"])
    // 20 seconds is the shortest step that announces the next one early.
    XCTAssertEqual(cues([20, 30]).prefix(2), ["0: Step 1", "10: Next: Step 2"])
    // A shorter step leaves the next step's announcement for the change.
    XCTAssertEqual(cues([19.5, 30]).prefix(5), ["0: Step 1", "16.5: 3", "17.5: 2", "18.5: 1", "19.5: Step 2"])
    XCTAssertEqual(cues([10, 30]).prefix(5), ["0: Step 1", "7: 3", "8: 2", "9: 1", "10: Step 2"])
    // Taps never play in a step's first second, next to the change tap.
    XCTAssertEqual(cues([1, 30]).prefix(2), ["0: Step 1", "1: Step 2"])
    // A run of short steps never announces two steps at once.
    XCTAssertEqual(cues([10, 10, 10]), [
      "0: Step 1", "7: 3", "8: 2", "9: 1", "10: Step 2", "17: 3", "18: 2", "19: 1", "20: Step 3",
      "27: 3", "28: 2", "29: 1", "30: Run steps complete",
    ])
  }

  func testAnAnnouncementStillSpeakingDelaysOrDefersTheNextStep() {
    // A short cue ends in time for the next step's announcement to start 9.7 seconds out.
    XCTAssertEqual(cues([20, 30], spoken: [9.5: "Halfway reached."]).prefix(3), [
      "0: Step 1", "9.5: Halfway reached.", "10: Next: Step 2",
    ])
    // The halfway cue would hold it past 8 seconds out, so the next step is announced at the change.
    XCTAssertEqual(cues([20, 30], spoken: [9.5: "Halfway. Turn around here if you're retracing your route."]).prefix(6), [
      "0: Step 1", "9.5: Halfway. Turn around here if you're retracing your route.", "17: 3", "18: 2", "19: 1",
      "20: Step 2",
    ])
    // A pause stops speech, so the announcement can play again on resuming.
    var countdown = RunStepCountdown()
    countdown.spoke("Halfway. Turn around here if you're retracing your route.", at: 50)
    XCTAssertEqual(countdown.update(index: 0, elapsed: 51, secondsLeft: 9, hasNext: true, at: 51), [])
    countdown.pause()
    XCTAssertEqual(countdown.update(index: 0, elapsed: 51.5, secondsLeft: 8.5, hasNext: true, at: 51.5), [.announceNext])
  }

  func testAnAnnouncementWithoutSpeechLeavesTheStepToSpeakAtTheChange() {
    // With Voice off, the announcement only taps, so turning Voice on before the change speaks the step there.
    var countdown = RunStepCountdown()
    XCTAssertEqual(countdown.update(index: 0, elapsed: 45, secondsLeft: 15, hasNext: true, at: 45), [.announceNext])
    XCTAssertFalse(countdown.spokeNext(during: 0))
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 50, secondsLeft: 10, hasNext: true), 0)
    // It isn't announced twice.
    XCTAssertEqual(countdown.update(index: 0, elapsed: 46, secondsLeft: 14, hasNext: true, at: 46), [])
    // Spoken, then cut off by turning Voice off: the change speaks the step again.
    var spoken = RunStepCountdown()
    _ = spoken.update(index: 0, elapsed: 45, secondsLeft: 15, hasNext: true, at: 45)
    spoken.spokeNextStep()
    XCTAssertTrue(spoken.spokeNext(during: 0))
    spoken.speechStopped()
    XCTAssertFalse(spoken.spokeNext(during: 0))
    XCTAssertEqual(spoken.update(index: 0, elapsed: 47, secondsLeft: 13, hasNext: true, at: 47), [])
  }

  /// Runs time steps on the half-second clock with the halfway cue due from `due`,
  /// checking it before each step change as the run does, and returns when it plays.
  private func halfwayPlays(_ lengths: [Double], due: Double) -> Double? {
    var countdown = RunStepCountdown()
    var index = 0
    var stepStart = 0.0
    var time = 0.0
    while index < lengths.count {
      time += 0.5
      let left = lengths[index] - (time - stepStart)
      if time >= due, !countdown.holdsHalfway(index: index, secondsLeft: left) { return time }
      if left <= 0 {
        index += 1
        stepStart = time
      }
    }
    return nil
  }

  func testTheHalfwayCueWaitsForOneStepChange() {
    // Due 3 seconds before the change, it plays at the next sample after it.
    XCTAssertEqual(halfwayPlays([60, 60], due: 57), 60.5)
    // Due earlier, it plays at once.
    XCTAssertEqual(halfwayPlays([60, 60], due: 30), 30)
    // A block of 4-second steps holds it for the first change only.
    XCTAssertEqual(halfwayPlays([4, 4, 4, 4, 4, 4], due: 1.5), 4.5)
    XCTAssertEqual(halfwayPlays([1, 1, 1, 1, 1, 1, 1, 1, 1, 1], due: 0.5), 1.5)
  }

  func testAProjectionThatSkipsPastTheAnnouncementLeavesItForTheChange() {
    var countdown = RunStepCountdown()
    XCTAssertEqual(countdown.update(index: 0, elapsed: 60, secondsLeft: 20, hasNext: true, at: 60), [])
    // The runner sped up, and 5 seconds now remain.
    XCTAssertEqual(countdown.update(index: 0, elapsed: 61, secondsLeft: 5, hasNext: true, at: 61), [])
    XCTAssertFalse(countdown.announcedNext)
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 61, secondsLeft: 5, hasNext: true), 5)
  }

  func testOneSampleAcrossSeveralSecondsTapsOnce() {
    var countdown = RunStepCountdown()
    _ = countdown.update(index: 0, elapsed: 60, secondsLeft: 3.5, hasNext: false, at: 60)
    XCTAssertEqual(countdown.update(index: 0, elapsed: 61, secondsLeft: 1.5, hasNext: false, at: 61), [.tap(2)])
    // A slower projection doesn't repeat a tap.
    XCTAssertEqual(countdown.update(index: 0, elapsed: 62, secondsLeft: 2.5, hasNext: false, at: 62), [])
    XCTAssertEqual(countdown.update(index: 0, elapsed: 62.5, secondsLeft: 1.9, hasNext: false, at: 62.5), [])
    XCTAssertEqual(countdown.update(index: 0, elapsed: 63, secondsLeft: 0.9, hasNext: false, at: 63), [.tap(1)])
  }

  func testANewStepStartsFresh() {
    var countdown = RunStepCountdown()
    _ = countdown.update(index: 0, elapsed: 40, secondsLeft: 20, hasNext: true, at: 40)
    XCTAssertEqual(countdown.update(index: 0, elapsed: 46, secondsLeft: 14, hasNext: true, at: 46), [.announceNext])
    countdown.spokeNextStep()
    XCTAssertTrue(countdown.spokeNext(during: 0))
    XCTAssertFalse(countdown.spokeNext(during: 1))
    XCTAssertEqual(countdown.update(index: 1, elapsed: 0.5, secondsLeft: 59.5, hasNext: true, at: 0.5), [])
    XCTAssertFalse(countdown.spokeNext(during: 0))
    XCTAssertFalse(countdown.announcedNext)
    XCTAssertEqual(countdown.index, 1)
  }

  func testDistanceStepsProjectTheTimeLeftFromPace() {
    let step = RunPlan.Step(name: "Fast", metric: .distance, target: 400, pace: nil)
    // The step's own pace, 5 minutes per kilometre, once it covers 15 seconds and 50 metres.
    XCTAssertEqual(
      RunStepCountdown.secondsLeft(step, remaining: 100, stepSeconds: 90, stepMetres: 300, recentPace: 330), 30,
      accuracy: 0.01)
    // Until then, the pace of recent kilometres.
    XCTAssertEqual(
      RunStepCountdown.secondsLeft(step, remaining: 100, stepSeconds: 10, stepMetres: 40, recentPace: 330), 33,
      accuracy: 0.01)
    // A GPS jump gives an impossible pace, so recent kilometres decide.
    XCTAssertEqual(
      RunStepCountdown.secondsLeft(step, remaining: 100, stepSeconds: 30, stepMetres: 1_000, recentPace: 330), 33,
      accuracy: 0.01)
    // With neither, a distance lead: 15 seconds is about 42 metres.
    XCTAssertEqual(
      RunStepCountdown.secondsLeft(step, remaining: 42, stepSeconds: 10, stepMetres: 40, recentPace: nil), 15.1,
      accuracy: 0.1)
    XCTAssertEqual(
      RunStepCountdown.secondsLeft(step, remaining: 100, stepSeconds: 10, stepMetres: 40, recentPace: 5_000), 36,
      accuracy: 0.01)
    // Time steps count their own seconds.
    let timed = RunPlan.Step(name: "Easy", metric: .time, target: 120, pace: nil)
    XCTAssertEqual(RunStepCountdown.secondsLeft(timed, remaining: 20, stepSeconds: 100, stepMetres: 1, recentPace: 900), 20)
  }

  func testStepCueTimesTheWaitForKilometreSplits() {
    var countdown = RunStepCountdown()
    // The next step is announced 15 seconds before the change.
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 30, secondsLeft: 30, hasNext: true), 15)
    // A short step announces the next one at the change.
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 5, secondsLeft: 10, hasNext: true), 10)
    // The last step ends with a spoken cue at the change.
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 30, secondsLeft: 30, hasNext: false), 30)
    // Once announced, nothing is spoken at the change.
    _ = countdown.update(index: 0, elapsed: 45, secondsLeft: 15, hasNext: true, at: 45)
    countdown.spokeNextStep()
    XCTAssertNil(countdown.stepCueIn(index: 0, elapsed: 46, secondsLeft: 14, hasNext: true))
    // Other cues wait through the countdown.
    XCTAssertEqual(countdown.stepCueIn(index: 0, elapsed: 56, secondsLeft: 4, hasNext: true), 0)
    XCTAssertTrue(RunStepCountdown.holdsOtherCues(secondsLeft: 4))
    XCTAssertFalse(RunStepCountdown.holdsOtherCues(secondsLeft: 4.5))
  }

  func testEarlyAnnouncementCarriesAKilometreReachedAroundIt() {
    // A 310-second step at 5 minutes per kilometre, then a 120-second step.
    let steps = [
      RunPlan.Step(name: "Easy", metric: .time, target: 310, pace: nil),
      RunPlan.Step(name: "Fast", metric: .time, target: 120, pace: nil),
    ]
    var splits = RunSplits()
    var progress = RunProgress()
    progress.beginRecording(at: Date(timeIntervalSince1970: 0))
    var countdown = RunStepCountdown()
    var spoken: [String] = []
    var seconds = 0.0
    while seconds < 700 {
      seconds += 0.5
      let metres = seconds * 1000 / 300
      let date = Date(timeIntervalSince1970: seconds)
      if let step = steps.indices.contains(progress.index) ? steps[progress.index] : nil {
        let covered = progress.covered(seconds: seconds, metres: metres)
        let left = RunStepCountdown.secondsLeft(
          step, remaining: progress.remaining(step, seconds: seconds, metres: metres),
          stepSeconds: covered.seconds, stepMetres: covered.metres, recentPace: nil)
        let hasNext = progress.index + 1 < steps.count
        if left <= 0 {
          let announced = countdown.spokeNext(during: progress.index)
          progress.advance(at: date, seconds: seconds, metres: metres, ending: .targetReached)
          if progress.index == steps.count {
            spoken.append(cue("Run steps complete.", &splits, seconds, metres))
          } else if !announced {
            spoken.append(cue(steps[progress.index].instruction, &splits, seconds, metres))
          }
        } else if countdown.update(
          index: progress.index, elapsed: covered.seconds, secondsLeft: left, hasNext: hasNext, at: seconds
        ).contains(.announceNext) {
          countdown.spokeNextStep()
          spoken.append(cue("Next: " + steps[progress.index + 1].instruction, &splits, seconds, metres))
        }
      }
      var stepCueIn: Double?
      if steps.indices.contains(progress.index) {
        let step = steps[progress.index]
        let covered = progress.covered(seconds: seconds, metres: metres)
        stepCueIn = countdown.stepCueIn(
          index: progress.index, elapsed: covered.seconds,
          secondsLeft: progress.remaining(step, seconds: seconds, metres: metres),
          hasNext: progress.index + 1 < steps.count)
      }
      if let split = splits.update(seconds: seconds, metres: metres, plannedCueIn: splits.plannedCueIn(
        stepCueIn: stepCueIn, halfway: nil, seconds: seconds, metres: metres)) {
        spoken.append("\(Int(seconds)): \(split.announcement)")
      }
    }
    XCTAssertEqual(spoken, [
      // 1 km falls 5 seconds after the announcement, so the announcement carries it.
      "295: Next: Fast. 2 minutes. Almost 1 kilometre at 5 minutes per kilometre.",
      // The change itself is only felt, and 2 km doesn't fall near a step cue.
      "430: Run steps complete.",
      "600: 2 kilometres at 5 minutes per kilometre.",
    ])
  }

  private func cue(_ text: String, _ splits: inout RunSplits, _ seconds: Double, _ metres: Double) -> String {
    let split = splits.combine(seconds: seconds, metres: metres).map { " " + $0.announcement } ?? ""
    return "\(Int(seconds)): \(text)\(split)"
  }
}
