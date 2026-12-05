import XCTest

/// Progress, History and Search, captured with the screen tour's harness and setup.
extension ScreenTourTests {
  /// Taps the first element whose test ID starts with `prefix`, scrolling it into view.
  @discardableResult
  private func tapFirst(_ prefix: String) -> Bool {
    let target = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", prefix)).firstMatch
    guard target.waitForExistence(timeout: 5) else { return false }
    for _ in 0..<6 where !target.isHittable { app.swipeUp() }
    target.tap()
    sleep(1)
    return true
  }

  private func goBack() {
    let button = app.navigationBars.buttons.firstMatch
    if button.exists { button.tap() }
    sleep(1)
  }

  /// Opens each Progress tab, History, one session's results, a removal and
  /// its Restore, and the Search tab with and without a query.
  func testHistoryProgressTour() throws {
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    sleep(3)

    openTab("Progress")
    XCTAssertTrue(element("progress-sessions").waitForExistence(timeout: 10), "Progress has no sessions chart.")
    capture("hp-01-progress")
    app.swipeUp()
    capture("hp-02-progress-end")
    app.swipeDown(velocity: .fast)
    for tab in ["strength", "runs", "bodyweight"] {
      XCTAssertTrue(tapFirst("progress-tab-\(tab)"), "Progress has no \(tab) tab.")
      capture("hp-03-progress-\(tab)")
    }
    tapFirst("progress-tab-overview")

    XCTAssertTrue(tapFirst("progress-open-history"), "Progress has no link to History.")
    XCTAssertTrue(element("history-list").waitForExistence(timeout: 10), "History shows no sessions.")
    capture("hp-04-history")
    if tapFirst("history-workout-") {
      capture("hp-05-history-workout")
      app.swipeUp()
      capture("hp-06-history-workout-sets")
      if tapFirst("history-remove-") {
        let remove = app.alerts.buttons["Remove"]
        if remove.waitForExistence(timeout: 5) { remove.tap() }
        sleep(2)
        app.swipeUp()
        capture("hp-07-history-removed")
        if tapFirst("history-restore-") {
          let restore = app.alerts.buttons["Restore"]
          if restore.waitForExistence(timeout: 5) { restore.tap() }
          sleep(1)
        }
      } else {
        goBack()
      }
    }
    if tapFirst("history-run-") {
      capture("hp-08-history-run")
      goBack()
    }
    goBack()

    // Search sits beside the tab bar with five tabs or fewer, and under More with six.
    if app.tabBars.buttons["Search"].waitForExistence(timeout: 5) {
      openTab("Search")
    } else {
      openTab("More")
      let row = app.cells.staticTexts["Search"].firstMatch
      if row.waitForExistence(timeout: 5) { row.tap() }
      sleep(2)
    }
    XCTAssertTrue(element("screen-search").waitForExistence(timeout: 10), "The Search tab didn't open.")
    capture("hp-09-search")
    let field = app.searchFields.firstMatch
    if field.waitForExistence(timeout: 5) {
      field.tap()
      field.typeText("run")
      sleep(1)
      capture("hp-10-search-run")
    }
  }
}
