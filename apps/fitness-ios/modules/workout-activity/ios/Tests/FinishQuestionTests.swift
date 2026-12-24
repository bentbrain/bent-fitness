import Foundation
import XCTest

@testable import FitnessRunProgress

final class FinishQuestionTests: XCTestCase {
  private func workout(_ fields: String) throws -> WorkoutSnapshot.Workout {
    let json = #"{"workoutId":"w1","revision":2,"units":"kg","completed":8,"total":9"# + fields + "}"
    return try JSONDecoder().decode(WorkoutSnapshot.Workout.self, from: Data(json.utf8))
  }

  func testAsksOnceItsTimeHasCome() throws {
    let done = try workout(#","left":0,"lastSetAt":1000000,"askAt":1300000,"finishBy":2800000"#)
    XCTAssertNil(done.question(at: 1_299_999))
    let question = try XCTUnwrap(done.question(at: 1_300_000))
    XCTAssertEqual(question.title, "Ready to finish?")
    XCTAssertEqual(question.detail(time: "6:42 pm"), "Your last set was at 6:42 pm.")
    XCTAssertEqual(done.finishBy, 2_800_000)
  }

  func testSaysWhatHappensToTheSetsLeft() throws {
    let left = try workout(#","left":1,"lastSetAt":1000000,"askAt":1900000"#)
    let question = try XCTUnwrap(left.question(at: 1_900_000))
    XCTAssertEqual(question.title, "Still training?")
    XCTAssertEqual(
      question.detail(time: "6:42 pm"), "Your last set was at 6:42 pm. Finishing marks the 1 set left as skipped.")
  }

  func testStillTrainingLeavesOnlyTheEarlierEnd() throws {
    let quiet = try workout(#","left":0,"lastSetAt":1000000"#)
    XCTAssertNil(quiet.question(at: 9_000_000))
    XCTAssertNil(quiet.earlierEnd(at: 1_299_999))
    XCTAssertEqual(quiet.earlierEnd(at: 1_300_000), 1_000_000)
  }

  func testASnapshotFromAnOlderIPhoneNeverAsks() throws {
    let older = try workout("")
    XCTAssertNil(older.question(at: 9_000_000))
    XCTAssertNil(older.earlierEnd(at: 9_000_000))
  }

  func testAnEarlierFinishSendsItsTime() throws {
    let command = WorkoutCommand.finish(try workout(""), at: 1_000_000)
    let fields = try XCTUnwrap(
      JSONSerialization.jsonObject(with: JSONEncoder().encode(command)) as? [String: Any])
    XCTAssertEqual(fields["action"] as? String, "finish")
    XCTAssertEqual(fields["at"] as? Double, 1_000_000)
    XCTAssertEqual(fields["revision"] as? Int, 2)
  }
}
