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
    running: [String: Any]?, scope: String = "first", runsDay: String? = "2026-12-08", ids: [String]? = nil
  ) throws -> WorkoutSnapshot {
    var fields: [String: Any] = ["version": 1, "scope": scope, "title": "Tuesday"]
    if let running { fields["running"] = running }
    if let runsDay { fields["runsDay"] = runsDay }
    if let ids { fields["runSessionIds"] = ids }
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
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: cached, confirmed: false), .unconfirmed)
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: nil, confirmed: false), .unconfirmed)
    // iPhone sends a placeholder before it loads the plan. It doesn't say the run was removed.
    let loading = try snapshot(running: nil, runsDay: nil)
    for confirmed in [true, false] {
      XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: loading, confirmed: confirmed), .unconfirmed)
    }
    XCTAssertNil(RunStartCheck.refusal(of: chosen, latest: loading))
    // Without a voice scope, a new sign-in scope can't tell an iPhone restart from another account.
    let unscoped = try plan(run(added, voice: nil))
    let reopened = try snapshot(running: run(added, scope: "second", voice: nil), scope: "second")
    XCTAssertEqual(RunStartCheck.decide(chosen: unscoped, latest: reopened, confirmed: true), .unconfirmed)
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
    XCTAssertEqual(RunStartCheck.decide(chosen: chosen, latest: legacy, confirmed: true), .unconfirmed)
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
    // Plans from before sessions had ids match by name.
    XCTAssertTrue(try plan(run(nil)).sameSession(as: try plan(run(nil))))
    XCTAssertFalse(try plan(run(nil)).sameSession(as: try plan(run(nil, name: "Tempo"))))
  }
}
