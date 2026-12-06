import XCTest

/// The workout screen, captured with the screen tour's harness and setup.
extension ScreenTourTests {
  /// The Start hold button of today's timed exercise, the last one. A
  /// workout shows only the current exercise's sets, so this opens the last
  /// exercise when its button isn't showing.
  func startHoldButton() -> XCUIElement? {
    if let hold = scrollTo(suffix: "-start-hold") { return hold }
    let rows = app.buttons.matching(NSPredicate(format: "identifier MATCHES %@", "exercise-[0-9]+"))
    guard rows.count > 0 else { return nil }
    let last = rows.element(boundBy: rows.count - 1)
    if !last.isHittable { _ = scrollTo(suffix: last.identifier) }
    last.tap()
    sleep(1)
    return scrollTo(suffix: "-start-hold")
  }

  /// The workout screen: the takeover with no tab bar, the set track, the
  /// first exercise done with a rest running, Rest done, an exercise opened
  /// from its row and the end of the screen. The workout is discarded at the
  /// end. Run it again with the Simulator in dark mode or at a larger text
  /// size to capture those.
  func testWorkoutTour() throws {
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    sleep(3)
    guard tap("start-workout") || tap("resume-workout") || tap("plan-start-workout") else {
      XCTFail("No workout to start.")
      return
    }
    XCTAssertTrue(element("workout-set-bar").waitForExistence(timeout: 20), "The workout did not open.")
    XCTAssertFalse(app.tabBars.firstMatch.isHittable, "The workout should hide the tab bar.")
    XCTAssertTrue(element("workout-week").exists, "The workout has no Week button.")
    XCTAssertTrue(element("finish-workout").exists, "The workout has no Finish button.")
    capture("workout-01-start")
    // Every set of the first exercise, so the second is current and its rest runs.
    var set = 0
    while element("set-0-\(set)-done").waitForExistence(timeout: 2) {
      element("set-0-\(set)-done").tap()
      if set == 0 { allowNotifications() }
      set += 1
    }
    XCTAssertGreaterThan(set, 0, "No set could be marked Done.")
    XCTAssertTrue(element("rest-less").waitForExistence(timeout: 5), "No rest is running.")
    sleep(1)
    capture("workout-02-rest")
    // Shorten the rest to under 20 seconds and let it end on screen.
    for _ in 0..<40 {
      // The timer reads "Rest timer: 1:23 of 2:00".
      let left = element("rest-remaining").label.split(separator: " ")
        .map { $0.split(separator: ":").compactMap { Int($0) } }
        .first { $0.count == 2 }
      guard let left, left[0] * 60 + left[1] > 20 else { break }
      element("rest-less").tap()
    }
    XCTAssertTrue(element("rest-announcement").waitForExistence(timeout: 40), "The rest did not end.")
    sleep(1)
    capture("workout-03-rest-done")
    let rows = app.buttons.matching(NSPredicate(format: "identifier MATCHES %@", "exercise-[0-9]+"))
    if rows.count > 0 {
      rows.element(boundBy: rows.count - 1).tap()
      sleep(1)
      if let opened = scrollTo(suffix: "-open") { reveal(opened) }
      capture("workout-04-opened")
    }
    if let discard = scrollTo(suffix: "discard-workout") {
      capture("workout-05-end")
      discard.tap()
      let confirm = app.alerts.buttons["Discard draft"]
      if confirm.waitForExistence(timeout: 5) { confirm.tap() }
    }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 10), "The tab bar did not return after the workout.")
  }
}
