import Foundation
import XCTest

@testable import FitnessRunProgress

final class RunStartCheckTests: XCTestCase {
  private let added = "4f0b8f9e-6a51-4c0f-9a43-0f0d8c1f2a10"
  private let other = "7c2d1e44-5b8a-4b2e-8f61-2d3c4b5a6e70"
  private let tomorrow = Date().timeIntervalSince1970 * 1000 + 86_400_000

  private func run(
    _ sessionId: String?, name: String = "Easy 8 km", metres: Int = 8000, scope: String = "first", day: String = "2026-12-08"
  ) -> [String: Any] {
    var fields: [String: Any] = [
      "scope": scope, "day": day, "expiresAt": tomorrow, "label": name,
      "run": ["name": name, "steps": [["name": "Easy", "metric": "distance", "target": metres]]],
    ]
    if let sessionId { fields["planSessionId"] = sessionId }
    return fields
  }

  private func plan(_ fields: [String: Any]) throws -> RunPlan {
    try JSONDecoder().decode(RunPlan.self, from: JSONSerialization.data(withJSONObject: fields))
  }

  private func snapshot(running: [String: Any]?, scope: String = "first") throws -> WorkoutSnapshot {
    var fields: [String: Any] = ["version": 1, "scope": scope, "title": "Tuesday"]
    if let running { fields["running"] = running }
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
