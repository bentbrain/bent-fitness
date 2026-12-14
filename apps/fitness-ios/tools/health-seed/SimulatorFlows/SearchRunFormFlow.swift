import XCTest

/// Search's run actions open a new Run form in the Week tab, above a Run
/// form already open there, and leave that form's changes as they were.
extension SyncFlowTests {
  /// Gives the flow an account with a run planned for today, so today's day
  /// in Week records it and Search offers View run plan on any day of the
  /// week. `scripts/flows.mjs` prepares that account before each attempt and
  /// sets `FITNESS_SIM_ACCOUNT` to `today=run`; run on its own, the flow
  /// resets the harness itself.
  private func planRunToday() async throws {
    if ProcessInfo.processInfo.environment["FITNESS_SIM_ACCOUNT"] == "today=run" { return }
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

  /// Waits until `predicate` holds for `object`, and ends the flow with
  /// `message` when it doesn't within `timeout`.
  private func waitUntil(
    _ predicate: NSPredicate, _ object: Any, timeout: TimeInterval, _ message: @autoclosure () -> String,
    file: StaticString = #filePath, line: UInt = #line
  ) throws {
    let expectation = XCTNSPredicateExpectation(predicate: predicate, object: object)
    try require(XCTWaiter.wait(for: [expectation], timeout: timeout) == .completed, message(), file: file, line: line)
  }

  /// Enters `digits` into `field` on its number pad, as a person does. Once
  /// the field has keyboard focus and the number pad shows each digit's key
  /// and the app's Done bar, each key is tapped in turn, and the field must
  /// then read exactly `digits`.
  ///
  /// The keys are tapped rather than sent with `typeText`, which sends
  /// hardware key events about 20 ms apart. On the iOS 27.2 Simulator the
  /// first key of a new input session syncs the keyboard's state, and a key
  /// that arrives before that sync answers is undone when it does, so "47"
  /// can read "4". XCTest waits for the app to settle between taps, as a
  /// person's taps on the number pad are spaced.
  private func enter(_ digits: String, in field: XCUIElement, of app: XCUIApplication) throws {
    field.tap()
    try waitUntil(
      NSPredicate(format: "hasKeyboardFocus == true"), field, timeout: 10,
      "Tapping Duration didn't focus it.\n\(app.debugDescription)")
    let keys = digits.map { app.keyboards.keys[String($0)] }
    for (digit, key) in zip(digits, keys) {
      try waitUntil(
        NSPredicate(format: "hittable == true"), key, timeout: 10,
        "The number pad has no \(digit) key.\n\(app.debugDescription)")
    }
    try waitUntil(
      NSPredicate(format: "hittable == true"), app.buttons["Close keyboard"], timeout: 10,
      "The number pad has no Done bar.\n\(app.debugDescription)")
    for key in keys { key.tap() }
    try waitUntil(
      NSPredicate(format: "value == %@", digits), field, timeout: 5,
      "The duration reads \(field.value as? String ?? "nothing") after entering \(digits).")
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
    let duration = "47"
    try enter(duration, in: minutes, of: app)
    app.buttons["Close keyboard"].tap()
    try waitUntil(
      NSPredicate(format: "exists == false"), app.keyboards.firstMatch, timeout: 5,
      "Done didn't close the number pad.\n\(app.debugDescription)")
    try require(
      minutes.value as? String == duration,
      "After closing the number pad, the duration reads \(minutes.value as? String ?? "nothing").")

    try openFromSearch(app, "search-run-plan-")
    try checkNewForm(app, from: "View run plan", keeping: duration)
    try openFromSearch(app, "search-record-run")
    try checkNewForm(app, from: "Record a run", keeping: duration)
  }
}
