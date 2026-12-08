import XCTest

/// The Food and Exercises tour, with the screen tour's harness and setup.
extension ScreenTourTests {
  /// Exercises and Food: the catalogue and a routine's filter, the How to
  /// sheet of an exercise in two routines, and Food from its rings to the
  /// last seven days.
  func testFoodAndExercisesTour() throws {
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    sleep(3)

    openTab("Exercises")
    XCTAssertTrue(element("exercises-list").waitForExistence(timeout: 10), "The catalogue is missing.")
    assertTitleHasKet("Exercises", in: element("page-title"))
    capture("exercises-1")
    let filters = element("exercises-filters").buttons
    XCTAssertGreaterThan(filters.count, 2, "Each routine needs a filter.")
    // A routine's filter is named "<routine name> routine", so none shares a fixed filter's name.
    XCTAssertTrue(filters.element(boundBy: 1).label.hasSuffix(" routine"), filters.element(boundBy: 1).label)
    let names = (0..<filters.count).map { filters.element(boundBy: $0).label }
    XCTAssertEqual(Set(names).count, names.count, "Two filters share a name: \(names)")
    filters.element(boundBy: 2).tap()
    XCTAssertTrue(filters.element(boundBy: 2).isSelected, "The routine's filter is not selected.")
    capture("exercises-2-filter")
    filters.element(boundBy: 0).tap()
    XCTAssertTrue(tap("exercise-row-row"), "The row is missing from the catalogue.")
    XCTAssertTrue(element("exercise-title").waitForExistence(timeout: 5), "How to did not open.")
    XCTAssertTrue(element("exercise-context").exists, "How to is missing its routines.")
    capture("exercises-3-howto")
    scrollView(for: "exercise-screen").swipeUp()
    capture("exercises-4-howto-record")
    if !tap("exercise-close") { dismissSheet() }

    openTab("Food")
    XCTAssertTrue(element("food-totals").waitForExistence(timeout: 10), "The food rings are missing.")
    XCTAssertTrue(element("food-add").exists, "Add food is missing.")
    capture("food-1")
    let food = scrollView(for: "screen-food")
    food.swipeUp()
    capture("food-2")
    food.swipeUp()
    capture("food-3")
  }
}
