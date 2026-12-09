import Foundation
import XCTest

@testable import FitnessRunProgress

final class RunStartCheckTests: XCTestCase {
  private let added = "4f0b8f9e-6a51-4c0f-9a43-0f0d8c1f2a10"
  private let other = "7c2d1e44-5b8a-4b2e-8f61-2d3c4b5a6e70"
  private let tomorrow = Date().timeIntervalSince1970 * 1000 + 86_400_000

  private func run(
    _ sessionId: String?, name: String = "Easy 8 km", metres: Int = 8000, scope: String = "first",
    voice: String? = "runner", day: String = "2026-12-08"
  ) -> [String: Any] {
    var fields: [String: Any] = [
      "scope": scope, "day": day, "expiresAt": tomorrow, "label": name,
      "run": ["name": name, "steps": [["name": "Easy", "metric": "distance", "target": metres]]],
    ]
    if let sessionId { fields["planSessionId"] = sessionId }
    if let voice { fields["voiceScope"] = voice }
    return fields
  }

  private func plan(_ fields: [String: Any]) throws -> RunPlan {
    try JSONDecoder().decode(RunPlan.self, from: JSONSerialization.data(withJSONObject: fields))
  }

  private func snapshot(
    running: [String: Any]?, scope: String = "first", runsDay: String? = "2026-12-08", ids: [String]? = nil,
    workout: Bool = false, pending: [String]? = nil, options: [[String: Any]]? = nil, changed: [String]? = nil,
    voice: String? = nil
  ) throws -> WorkoutSnapshot {
    var fields: [String: Any] = ["version": 1, "scope": scope, "title": "Tuesday"]
    if let running { fields["running"] = running }
    if let options { fields["runningOptions"] = options }
    if let changed { fields["changedRunSessionIds"] = changed }
    if let voice { fields["voiceScope"] = voice }
    if workout {
      fields["workout"] = ["workoutId": other, "revision": 1, "units": "kg", "completed": 0, "total": 3]
    }
    if let runsDay { fields["runsDay"] = runsDay }
    if let ids { fields["runSessionIds"] = ids }
    if let pending { fields["pendingWorkoutIds"] = pending }
    return try JSONDecoder().decode(WorkoutSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
  }

  func testAConfirmedPlanStartsItsLatestCopy() throws {
    let chosen = try plan(run(added))
    // iPhone reopened since, so the latest copy belongs to a new sign-in scope.
    let latest = try snapshot(running: run(added, scope: "second"), scope: "second")
    XCTAssertEqual(
      RunStartCheck.decide(chosen: chosen, latest: latest, confirmed: true),
      .start(try plan(run(added, scope: "second")))
    )
  }

  func testARunThePlanNoLongerHasNeverStarts() throws {
    let chosen = try plan(run(added))
    let replaced = try snapshot(running: run(other, name: "Easy with strides"))
    let restDay = try snapshot(running: nil)
    for confirmed in [true, false] {
      // A copy iPhone sent after the Watch showed the run outranks the one it showed,
      // even when iPhone couldn't reach Fitness.
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: replaced, confirmed: confirmed), .removed)
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: restDay, confirmed: confirmed), .removed)
    }
    let nextDay = try snapshot(running: run(added, day: "2026-12-09"))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: nextDay, confirmed: true), .removed)
  }

  func testAChangedRunWaitsForTheRunnerToCheckIt() throws {
    let chosen = try plan(run(added))
    let shorter = try snapshot(running: run(added, metres: 6000))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: shorter, confirmed: true), .changed)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: shorter, confirmed: false), .changed)
  }

  func testAPlanFitnessCouldNotCheckAsksFirst() throws {
    let chosen = try plan(run(added))
    let cached = try snapshot(running: run(added))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: cached, confirmed: false), .unconfirmed(chosen))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: nil, confirmed: false), .unconfirmed(chosen))
    // iPhone sends a placeholder before it loads the plan. It doesn't say the run was removed.
    let loading = try snapshot(running: nil, runsDay: nil)
    for confirmed in [true, false] {
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: loading, confirmed: confirmed), .unconfirmed(chosen))
    }
    XCTAssertNil(RunStartCheck.refusal(of: chosen, latest: loading))
    // Without a voice scope, a new sign-in scope can't tell an iPhone restart from another account.
    let unscoped = try plan(run(added, voice: nil))
    let reopened = try snapshot(running: run(added, scope: "second", voice: nil), scope: "second")
    XCTAssertEqual(RunStartCheck.decide(chosen: unscoped, latest: reopened, confirmed: true), .unconfirmed(unscoped))
  }

  func testAnotherAccountsMatchingRunNeverStarts() throws {
    let chosen = try plan(run(added))
    let otherAccount = try snapshot(running: run(added, scope: "second", voice: "someone"), scope: "second")
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: otherAccount, confirmed: true), .removed)
  }

  func testALaterRunOfTheDayStartsWhileTheSnapshotNamesIt() throws {
    let chosen = try plan(run(other, name: "Tempo"))
    let listed = try snapshot(running: run(added), ids: [added, other.uppercased()])
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: listed, confirmed: true), .start(chosen))
    XCTAssertNil(RunStartCheck.refusal(of: chosen, latest: listed))
    let removed = try snapshot(running: run(added))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: removed, confirmed: true), .removed)
    XCTAssertEqual(RunStartCheck.refusal(of: chosen, latest: removed), "This run isn't in today's plan any more.")
    // An older iPhone build sends only the first run, which says nothing about the others.
    let legacy = try snapshot(running: run(added), runsDay: nil)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: legacy, confirmed: true), .unconfirmed(chosen))
  }

  func testALaterRunOfTheDayIsCheckedByItsSteps() throws {
    let chosen = try plan(run(other, name: "Tempo"))
    let first = run(added)
    let same = try snapshot(running: first, ids: [added, other], options: [first, run(other, name: "Tempo")])
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: same, confirmed: true), .start(chosen))
    // Another device changed the later run after iPhone sent it.
    let shorter = try snapshot(
      running: first, ids: [added, other], options: [first, run(other, name: "Tempo", metres: 6000)]
    )
    for confirmed in [true, false] {
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: shorter, confirmed: confirmed), .changed)
    }
    XCTAssertEqual(RunStartCheck.refusal(of: chosen, latest: shorter), "Today's run changed. Check it, then start again.")
    // iPhone reopened since, so the later run's latest copy carries the new sign-in.
    let reopened = try snapshot(
      running: run(added, scope: "second"), scope: "second", ids: [added, other],
      options: [run(added, scope: "second"), run(other, name: "Tempo", scope: "second")]
    )
    XCTAssertEqual(
      RunStartCheck.decide(chosen: chosen, latest: reopened, confirmed: true),
      .start(try plan(run(other, name: "Tempo", scope: "second")))
    )
    let removed = try snapshot(running: first, ids: [added], options: [first, run("9a1c0b6e-2f4d-4e8a-b1c3-5d6e7f809a1b")])
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: removed, confirmed: true), .removed)
  }

  func testARunFitnessChangedBehindAPlanChangeIsCalledChanged() throws {
    let chosen = try plan(run(added))
    let unsent = [WorkoutSnapshot.settingsId]
    // iPhone's copy leaves the run out, because Fitness has it with other steps.
    let onlyRun = try snapshot(running: nil, pending: unsent, changed: [added.uppercased()], voice: "runner")
    let laterRun = try snapshot(running: run(other), ids: [other], pending: unsent, changed: [added], voice: "runner")
    for latest in [onlyRun, laterRun] {
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: latest, confirmed: true), .changed)
    }
    // The regular run, which an older plan leaves without an id.
    let regular = "00000000-0000-4000-8000-000000000070"
    let changedRegular = try snapshot(running: nil, pending: unsent, changed: [regular], voice: "runner")
    XCTAssertEqual(RunStartCheck.decide(chosen: try plan(run(nil)), latest: changedRegular, confirmed: true), .changed)
    // Another account's changed session, or a run Fitness removed, still counts as removed.
    let someoneElse = try snapshot(running: nil, scope: "second", pending: unsent, changed: [added], voice: "someone")
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: someoneElse, confirmed: true), .removed)
    let removed = try snapshot(running: nil, pending: unsent, changed: [other], voice: "runner")
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: removed, confirmed: true), .removed)
  }

  func testTheRegularRunMatchesOnceFitnessGivesItAnId() throws {
    let regular = "00000000-0000-4000-8000-000000000070"
    let chosen = try plan(run(nil))
    let latest = try snapshot(running: run(regular))
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: latest, confirmed: true), .start(try plan(run(regular))))
  }

  func testSessionsMatchByIdWhateverTheCase() throws {
    let chosen = try plan(run(added.uppercased()))
    XCTAssertTrue(chosen.sameSession(as: try plan(run(added))))
    XCTAssertFalse(chosen.sameSession(as: try plan(run(nil))))
    // Before sessions had ids, a day had one session, so a renamed run is the same session.
    XCTAssertTrue(try plan(run(nil)).sameSession(as: try plan(run(nil, name: "Tempo"))))
    let renamed = try snapshot(running: run(nil, name: "Tempo"), runsDay: nil)
    XCTAssertEqual(RunStartCheck.decide(chosen: try plan(run(nil)), latest: renamed, confirmed: true), .changed)
  }

  func testOnlyTheRunItselfDecidesWhetherItChanged() throws {
    // A second run with the same name numbers the first one's label.
    let chosen = try plan(run(added))
    var numbered = run(added)
    numbered["label"] = "Easy 8 km (1 of 2)"
    let latest = try snapshot(running: numbered, ids: [added, other])
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: latest, confirmed: true), .start(try plan(numbered)))
  }

  func testAnotherDayOrAWorkoutInProgressStopsTheRun() throws {
    let chosen = try plan(run(added))
    // A time zone change can make it another day for the account before the run expires.
    let movedDay = try snapshot(running: nil, runsDay: "2026-12-09")
    for confirmed in [true, false] {
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: movedDay, confirmed: confirmed), .removed)
    }
    let busy = try snapshot(running: nil, runsDay: nil, workout: true)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: busy, confirmed: false), .workoutInProgress)
    XCTAssertEqual(
      RunStartCheck.refusal(of: chosen, latest: busy), "Finish the workout in progress on iPhone, then start the run."
    )
  }

  func testAPlanChangeFitnessHasNotSavedAsksFirst() throws {
    let chosen = try plan(run(added))
    let unsent = ["00000000-0000-4000-8000-000000000001".uppercased()]
    let same = try snapshot(running: run(added), pending: unsent)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: same, confirmed: true), .unconfirmed(chosen))
    // Start anyway still goes ahead, and a run iPhone's copy left out still never starts.
    XCTAssertNil(RunStartCheck.refusal(of: chosen, latest: same))
    let restDay = try snapshot(running: nil, pending: unsent)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: restDay, confirmed: true), .removed)
    // After iPhone reopens, Start anyway starts iPhone's copy, which carries the new sign-in.
    let reopened = try snapshot(running: run(added, scope: "second"), scope: "second", pending: unsent)
    XCTAssertEqual(
      RunStartCheck.decide(chosen: chosen, latest: reopened, confirmed: true), .unconfirmed(try plan(run(added, scope: "second")))
    )
    // Another record waiting to send leaves the plan confirmed.
    let workout = try snapshot(running: run(added), pending: [other])
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: workout, confirmed: true), .start(try plan(run(added))))
  }
}
