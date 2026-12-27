import Foundation
import XCTest

@testable import FitnessRunProgress

@MainActor
private final class FakeRoute: CueRoute {
  var isOpen: Bool
  private(set) var sent = 0
  var answered: (@MainActor ([String: Any]) -> Void)?
  var failed: (@MainActor (CueFailure) -> Void)?

  init(open: Bool) { isOpen = open }

  func send(
    _ fields: [String: Any],
    answered: @escaping @MainActor ([String: Any]) -> Void,
    failed: @escaping @MainActor (CueFailure) -> Void
  ) {
    sent += 1
    self.answered = answered
    self.failed = failed
  }
}

@MainActor
final class CueRoutesTests: XCTestCase {
  /// The runner's wrist is down: Watch Connectivity can't reach iPhone, the mirrored run can.
  func testCueReachesIPhoneWithTheWristDown() {
    let messages = FakeRoute(open: false)
    let mirror = MirrorRoute()
    // iPhone's side: accept every offer.
    mirror.transmit = { [weak mirror] data, sent in
      sent(true)
      guard let frame = CueFrame(data) else { return XCTFail("Not a cue frame") }
      XCTAssertEqual(frame.fields["runCueOffer"] as? String, "Run for 5 minutes.")
      guard let answer = CueFrame(id: frame.id, isAnswer: true, fields: ["accept": true]).data else { return }
      MainActor.assumeIsolated { mirror?.receive(answer) }
    }
    let routes = CueRoutes([messages, mirror])
    XCTAssertTrue(routes.isOpen)
    var accepted: Bool?
    routes.send(["runCueOffer": "Run for 5 minutes.", "at": 1.5]) { accepted = $0["accept"] as? Bool }
    XCTAssertEqual(accepted, true)
    XCTAssertEqual(messages.sent, 0)
  }

  func testKeepsTheFirstAnswerOnly() {
    let first = FakeRoute(open: true)
    let second = FakeRoute(open: true)
    var answers = 0
    var failures = 0
    CueRoutes([first, second]).send([:]) { _ in answers += 1 } failed: { _ in failures += 1 }
    first.failed?(.undelivered)
    second.answered?(["accept": true])
    first.answered?(["accept": true])
    XCTAssertEqual(answers, 1)
    XCTAssertEqual(failures, 0)
  }

  /// A cue iPhone may hold isn't spoken on the Watch as well.
  func testFailsAsUndeliveredOnlyWhenNoRouteDelivered() {
    var results: [CueFailure] = []
    CueRoutes([FakeRoute(open: false)]).send([:], failed: { results.append($0) })
    let first = FakeRoute(open: true)
    let second = FakeRoute(open: true)
    let routes = CueRoutes([first, second])
    routes.send([:], failed: { results.append($0) })
    first.failed?(.undelivered)
    XCTAssertEqual(results, [.undelivered])
    second.failed?(.undelivered)
    XCTAssertEqual(results, [.undelivered, .undelivered])
    routes.send([:], failed: { results.append($0) })
    first.failed?(.unanswered)
    second.failed?(.undelivered)
    XCTAssertEqual(results, [.undelivered, .undelivered, .unanswered])
  }

  func testMirrorRouteGivesUpOnAnAnswerThatNeverComes() async {
    let mirror = MirrorRoute(answerSeconds: 0.05)
    mirror.transmit = { _, sent in sent(true) }
    let failure = await withCheckedContinuation { continuation in
      mirror.send([:], answered: { _ in XCTFail("Unexpected answer") }, failed: { continuation.resume(returning: $0) })
    }
    XCTAssertEqual(failure, .unanswered)
  }

  func testMirrorRouteReportsDataThatWasNotSent() async {
    let mirror = MirrorRoute()
    mirror.transmit = { _, sent in sent(false) }
    let failure = await withCheckedContinuation { continuation in
      mirror.send([:], answered: { _ in XCTFail("Unexpected answer") }, failed: { continuation.resume(returning: $0) })
    }
    XCTAssertEqual(failure, .undelivered)
  }

  func testIgnoresDataThatIsNotAFrame() {
    XCTAssertNil(CueFrame(Data("hello".utf8)))
  }
}
