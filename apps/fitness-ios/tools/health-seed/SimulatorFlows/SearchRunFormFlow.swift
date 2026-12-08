import XCTest

/// Search's run actions open a new Run form in the Week tab, above a Run
/// form already open there, and leave that form's changes as they were.
extension SyncFlowTests {
  /// Resets the harness to an account with a run planned for today, so
  /// today's day in Week records it and Search offers View run plan on any
  /// day of the week.
  private func planRunToday() async throws {
    let url = origin.appending(path: "__reset").appending(queryItems: [URLQueryItem(name: "today", value: "run")])
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    let (_, response) = try await URLSession.shared.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode
    try require(status == 204, "The harness reset answered \(status.map(String.init) ?? "nothing").")
  }

  /// The top Run form's Duration field, scrolled into reach.
  private func runMinutes(_ app: XCUIApplication) throws -> XCUIElement {
    let minutes = element(app, "run-minutes")
    try require(minutes.waitForExistence(timeout: 10), "No Run form opened.\n\(app.debugDescription)")
    for _ in 0..<3 where !minutes.isHittable { app.swipeUp() }
    return minutes
  }

  /// Opens the Search tab and taps the result whose test ID starts with `id`.
  private func openFromSearch(_ app: XCUIApplication, _ id: String) throws {
    let tab = app.tabBars.buttons["Search"]
    try require(tab.waitForExistence(timeout: 10), "The tab bar has no Search tab.\n\(app.debugDescription)")
    tab.tap()
    let result = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", id)).firstMatch
    try require(result.waitForExistence(timeout: 10), "Search has no \(id) result.\n\(app.debugDescription)")
    result.tap()
  }

  /// Checks that the action opened a new, empty Run form above the first,
  /// then goes back and checks that the first form kept its duration.
  private func checkNewForm(_ app: XCUIApplication, from action: String, keeping duration: String) throws {
    let opened = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND value != %@", duration), object: element(app, "run-minutes"))
    try require(
      XCTWaiter.wait(for: [opened], timeout: 10) == .completed,
      "\(action) didn't open a new Run form above the one in Week.\n\(app.debugDescription)")
    let back = app.navigationBars.buttons.firstMatch
    try require(back.waitForExistence(timeout: 5), "The new Run form has no back button.\n\(app.debugDescription)")
    back.tap()
    let kept = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "value == %@", duration), object: element(app, "run-minutes"))
    try require(
      XCTWaiter.wait(for: [kept], timeout: 10) == .completed,
      "After \(action), the Run form in Week lost its duration.\n\(app.debugDescription)")
  }

  /// Opens today's Run form in Week and enters a duration, then opens View
  /// run plan and Record a run from Search. Each opens a new, empty Run form,
  /// and going back from it shows the first form with its duration.
  func testSearchRunActionsKeepTheOpenRunForm() async throws {
    try await planRunToday()
    let app = XCUIApplication(bundleIdentifier: Self.appId)
    try signIn(app)

    // Today's run, from its day in Week.
    let today = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH 'week-day-' AND label CONTAINS ', today'")).firstMatch
    try require(today.waitForExistence(timeout: 60), "Week shows no today.\n\(app.debugDescription)")
    today.tap()
    let sheet = element(app, "day-sheet-expanded")
    try require(sheet.waitForExistence(timeout: 10), "Today didn't open its day sheet.\n\(app.debugDescription)")
    let record = sheet.descendants(matching: .any)["record-run"].firstMatch
    try require(record.waitForExistence(timeout: 5), "Today's sheet has no run to record.\n\(app.debugDescription)")
    for _ in 0..<4 where !record.isHittable { sheet.swipeUp() }
    record.tap()

    let minutes = try runMinutes(app)
    minutes.tap()
    minutes.typeText("47")
    let close = app.buttons["Close keyboard"]
    if close.waitForExistence(timeout: 5) { close.tap() }
    let duration = minutes.value as? String ?? ""
    try require(duration.contains("47"), "The duration reads \(duration) after typing 47.")

    try openFromSearch(app, "search-run-plan-")
    try checkNewForm(app, from: "View run plan", keeping: duration)
    try openFromSearch(app, "search-record-run")
    try checkNewForm(app, from: "Record a run", keeping: duration)
  }
}
