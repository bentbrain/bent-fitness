import XCTest
@testable import FitnessHealthCore

final class RunRoutePaceTests: XCTestCase {
  func testDistanceAddsUpAlongTheRoute() {
    XCTAssertEqual(RunRoutePace.cumulative([0, 10, 20, -3, 5]), [0, 10, 30, 30, 35])
    XCTAssertEqual(RunRoutePace.cumulative([]), [])
  }

  func testPaceIsMeasuredOverAWindowAroundEachSegment() {
    // 10 m every 3 s is 5:00 a kilometre throughout.
    let metres = (0..<30).map { Double($0) * 10 }
    let seconds = (0..<30).map { Double($0) * 3 }
    let paces = RunRoutePace.paces(metres: metres, seconds: seconds)
    XCTAssertNil(paces[0])
    for pace in paces.dropFirst() { XCTAssertEqual(pace ?? 0, 300, accuracy: 0.001) }
  }

  func testOneJumpyFixDoesNotPaintAStripe() {
    var metres = (0..<30).map { Double($0) * 10 }
    let seconds = (0..<30).map { Double($0) * 3 }
    // One fix 8 m ahead of where it should be makes a 2-metre segment and an 18-metre one.
    metres[15] += 8
    let paces = RunRoutePace.paces(metres: metres, seconds: seconds)
    XCTAssertEqual(paces[15] ?? 0, 300, accuracy: 30)
    XCTAssertEqual(paces[16] ?? 0, 300, accuracy: 30)
  }

  func testStandingStillHasNoPace() {
    let metres: [Double] = [0, 0.5, 1, 1.2]
    let seconds: [Double] = [0, 60, 120, 180]
    XCTAssertEqual(RunRoutePace.paces(metres: metres, seconds: seconds), [nil, nil, nil, nil])
    XCTAssertEqual(RunRoutePace.paces(metres: [0], seconds: [0]), [nil])
  }

  func testPositionOnTheRamp() {
    XCTAssertEqual(RunRoutePace.position(300, fast: 260, slow: 340), 0.5)
    XCTAssertEqual(RunRoutePace.position(400, fast: 260, slow: 340), 0)
    XCTAssertEqual(RunRoutePace.position(200, fast: 260, slow: 340), 1)
    XCTAssertEqual(RunRoutePace.position(300, fast: 300, slow: 300), 0.5)
  }

  func testAMomentSitsByDistanceAlongTheRoute() {
    let metres: [Double] = [0, 100, 100, 300]
    XCTAssertEqual(RunRoutePace.locate(0.5, metres: metres)?.index, 3)
    XCTAssertEqual(RunRoutePace.locate(0.5, metres: metres)?.through ?? 0, 0.25, accuracy: 0.0001)
    XCTAssertEqual(RunRoutePace.locate(0, metres: metres)?.index, 1)
    XCTAssertEqual(RunRoutePace.locate(0, metres: metres)?.through, 0)
    XCTAssertEqual(RunRoutePace.locate(2, metres: metres)?.index, 3)
    XCTAssertEqual(RunRoutePace.locate(2, metres: metres)?.through, 1)
    XCTAssertNil(RunRoutePace.locate(0.5, metres: [0, 0]))
  }
}
