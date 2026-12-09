import XCTest

/// A correction with changes asks before another tab's History link closes it.
extension ScreenTourTests {
  /// Opens History from the Search tab, through More while the tab bar holds six tabs.
  private func openHistoryFromSearch() {
    if app.tabBars.buttons["Search"].waitForExistence(timeout: 5) {
      openTab("Search")
    } else {
      openTab("More")
      let row = app.cells.staticTexts["Search"].firstMatch
      if row.waitForExistence(timeout: 5) { row.tap() }
      sleep(2)
    }
    // Go to lists History below the other groups; tapping scrolls it into view.
    let history = element("search-go-history")
    XCTAssertTrue(history.waitForExistence(timeout: 10), "Search has no History page.")
    history.tap()
    sleep(1)
  }

  func testCorrectionAsksBeforeHistoryOpensFromAnotherTab() throws {
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    sleep(3)

    openTab("Progress")
    XCTAssertTrue(tap("progress-open-history", timeout: 10), "Progress has no link to History.")
    let workout = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", "history-workout-")).firstMatch
    XCTAssertTrue(workout.waitForExistence(timeout: 10), "History shows no workouts.")
    workout.tap()
    let correct = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", "history-correct-")).firstMatch
    XCTAssertTrue(correct.waitForExistence(timeout: 10), "The workout has no Correct workout button.")
    correct.tap()
    XCTAssertTrue(element("screen-correction").waitForExistence(timeout: 10), "The correction didn't open.")
    let reason = element("correction-reason")
    XCTAssertTrue(reason.waitForExistence(timeout: 5), "The correction has no reason field.")
    reason.tap()
    reason.typeText("Synthetic weight fix\n")
    sleep(1)

    let prompt = app.alerts["Leave without saving this correction?"]
    openHistoryFromSearch()
    XCTAssertTrue(prompt.waitForExistence(timeout: 5), "History opened without asking to discard the correction.")
    capture("correction-discard-prompt")
    prompt.buttons["Keep editing"].tap()
    sleep(1)
    XCTAssertTrue(element("screen-correction").exists, "Keep editing closed the correction.")

    openHistoryFromSearch()
    XCTAssertTrue(prompt.waitForExistence(timeout: 5), "History opened without asking a second time.")
    prompt.buttons["Leave"].tap()
    XCTAssertTrue(element("history-list").waitForExistence(timeout: 10), "Leave didn't open History.")
    XCTAssertFalse(element("screen-correction").exists, "The correction stayed open after Leave.")
  }
}
