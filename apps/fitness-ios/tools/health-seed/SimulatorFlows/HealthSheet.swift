import XCTest

/// Drives the Health access sheet, which HealthKit shows inside the app's
/// own window. The sheet lists a "Select All" cell and a switch per type,
/// then a confirming button at the end of the list: Allow, or on iOS 27 for
/// a read-only request, Continue. iOS 27 then asks how much history to share,
/// the past 30 days or all of it, before Allow. Don't Allow is followed by an
/// alert that points to the Health app.
///
/// Each button is tapped once it is on screen and has stopped moving: under
/// load, a tap while the list still scrolls can land on the button beside
/// it, such as Don't Allow below Continue.
@MainActor
enum HealthSheet {
  static let selectAll = "UIA.Health.AuthSheet.AllCategoryButton"
  static let timeBounded = "HealthUI.HKAuthorizationTimeBoundedView"

  /// The history choices the sheet offers for read access.
  enum History: String {
    case all = "All Recorded Data and Future Data"
    case past30Days = "Past 30 Days and Future Data"
  }

  /// Health Seed, launched by its bundle identifier. XCTest launches the
  /// test target's own app, `XCUIApplication()`, through xcodebuild, which
  /// on a busy iOS 27.2 Simulator can take most of a minute or never report
  /// the app's process ID; an app named by its identifier is launched by
  /// the Simulator's test manager, as byo.fitness is.
  static func seeder() -> XCUIApplication {
    XCUIApplication(bundleIdentifier: "build.bent.fitness.healthseed")
  }

  /// Taps Seed in Health Seed and allows write access. Each wait is for the
  /// sheet or Health Seed's answer, whichever comes first. On the iOS 27.2
  /// Simulator the sheet can take a minute to appear. When HealthKit's
  /// request times out before its sheet appears, Health Seed shows Failed and
  /// Seed is tapped again, which then shows the sheet within seconds. When
  /// the request waits `stall` seconds with neither, Health Seed is relaunched
  /// and asks again. Quitting Health Seed while its request waits holds up
  /// Health's next requests for minutes, so `stall` is well past the time
  /// the sheet takes.
  static func seed(_ app: XCUIApplication, timeout: TimeInterval = 240, stall: TimeInterval = 150) {
    let status = app.staticTexts["status"]
    let sheet = app.cells[selectAll]
    let next = app.descendants(matching: .any).matching(
      NSPredicate(
        format: "identifier == %@ OR (identifier == 'status' AND (label BEGINSWITH 'Seeded' OR label BEGINSWITH 'Failed'))",
        selectAll)
    ).firstMatch
    let deadline = Date().addingTimeInterval(timeout)
    app.buttons["seed"].tap()
    while deadline.timeIntervalSinceNow > 0 {
      guard next.waitForExistence(timeout: min(stall, deadline.timeIntervalSinceNow)) else {
        guard deadline.timeIntervalSinceNow > 0 else { return }
        app.terminate()
        app.launch()
        app.buttons["seed"].tap()
        continue
      }
      if status.label.hasPrefix("Seeded") { return }
      if sheet.exists {
        allowAll(in: app)
        // The sheet closes before Health Seed answers.
        _ = XCTWaiter.wait(
          for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: sheet)],
          timeout: 15)
      } else {
        app.buttons["seed"].tap()
      }
    }
  }

  /// Whether the sheet appeared within the timeout.
  static func appears(in app: XCUIApplication, timeout: TimeInterval = 15) -> Bool {
    app.cells[selectAll].waitForExistence(timeout: timeout)
  }

  /// Turns on every requested type and allows access. A Turn On All tap
  /// made while the sheet is still settling can be lost, so each switch
  /// still off is then turned on by itself. Tapping Turn On All again could
  /// turn every switch off if the first tap took effect late.
  static func allowAll(in app: XCUIApplication, history: History = .all, timeout: TimeInterval = 15) {
    guard appears(in: app, timeout: timeout) else {
      XCTFail("The Health access sheet did not appear.\n\(app.debugDescription)")
      return
    }
    let all = app.cells[selectAll]
    // The Fitness switches behind the Health sheet can remain in the
    // accessibility tree. Only operate on the sheet's permission rows.
    let switches = app.tables.firstMatch.switches
    let off = switches.matching(NSPredicate(format: "value == '0'")).firstMatch
    let allOn = NSPredicate(format: "exists == false")
    waitUntilStill(all)
    all.tap()
    // Each tap, including the last, has its own wait for every switch to be on.
    var taps = 0
    while XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: allOn, object: off)], timeout: taps == 0 ? 5 : 2)
      != .completed && taps < 16
    {
      taps += 1
      // The switch is found again by its label, which names its row. If a
      // late Turn On All turns it on first, this tap turns it off, and the
      // next pass turns it back on.
      guard let label = try? off.snapshot().label else { continue }
      let target = switches.matching(NSPredicate(format: "label == %@", label)).firstMatch
      for _ in 0..<3 where !onScreen(target, in: app) { app.tables.firstMatch.swipeUp() }
      for _ in 0..<6 where !onScreen(target, in: app) { app.tables.firstMatch.swipeDown() }
      target.tap()
    }
    if let label = try? off.snapshot().label { XCTFail("The \(label) switch stayed off.\n\(app.debugDescription)") }
    // iOS 27 labels the button Continue for read-only requests.
    tapLabel(["Allow", "Continue"], in: app)
    // Read requests can then ask how much history to share.
    let window = app.navigationBars[timeBounded]
    if window.waitForExistence(timeout: 5) {
      tapLabel([history.rawValue], in: app)
      tapLabel(["Allow"], in: app)
    }
    // With every type on, this alert means Health took the request as Don't Allow.
    if app.alerts.buttons["OK"].waitForExistence(timeout: 5) {
      XCTFail("Health took the request as Don't Allow.\n\(app.debugDescription)")
    }
  }

  /// Turns on only the listed types, by their names in the sheet, such as
  /// "Weight", and allows access. Each switch is found by its label: with
  /// many types listed, the sheet can give a switch the identifier of
  /// another type.
  static func allow(_ types: [String], in app: XCUIApplication, timeout: TimeInterval = 15) {
    guard appears(in: app, timeout: timeout) else {
      XCTFail("The Health access sheet did not appear.\n\(app.debugDescription)")
      return
    }
    for type in types {
      let toggle = app.switches.matching(NSPredicate(format: "label == %@", type)).firstMatch
      var swipes = 0
      while !onScreen(toggle, in: app) && swipes < 6 {
        app.tables.firstMatch.swipeUp()
        swipes += 1
      }
      // A tap while the sheet is still settling can leave the switch off,
      // so each switch is checked and tapped again until it is on.
      let on = NSPredicate(format: "value == '1'")
      for _ in 0..<3 where !on.evaluate(with: toggle) {
        toggle.tap()
        _ = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: on, object: toggle)], timeout: 2)
      }
      if !on.evaluate(with: toggle) { XCTFail("The \(type) switch stayed off.\n\(app.debugDescription)") }
    }
    tapLabel(["Allow", "Continue"], in: app)
    let window = app.navigationBars[timeBounded]
    if window.waitForExistence(timeout: 5) {
      tapLabel([History.all.rawValue], in: app)
      tapLabel(["Allow"], in: app)
    }
  }

  /// Leaves every type off and closes the sheet.
  static func denyAll(in app: XCUIApplication, timeout: TimeInterval = 15) {
    guard appears(in: app, timeout: timeout) else {
      XCTFail("The Health access sheet did not appear.\n\(app.debugDescription)")
      return
    }
    tapLabel(["Don\u{2019}t Allow"], in: app)
    // HealthKit then says categories can be turned on later in Health.
    let done = app.buttons["OK"]
    if done.waitForExistence(timeout: 10) { done.tap() }
  }

  private static func tapLabel(_ labels: [String], in app: XCUIApplication) {
    let element = app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", labels)).firstMatch
    var swipes = 0
    while !element.isHittable && swipes < 6 {
      app.tables.firstMatch.swipeUp(velocity: .slow)
      swipes += 1
    }
    waitUntilStill(element)
    element.tap()
  }

  /// Whether the element's centre is inside the app's window. Asking a
  /// switch scrolled out of the iOS 27.2 sheet whether it is hittable fails
  /// the test, as XCTest finds no point to tap on it, so the switch helpers
  /// read its frame instead.
  private static func onScreen(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
    guard element.exists else { return false }
    let frame = element.frame
    return !frame.isEmpty && app.windows.firstMatch.frame.contains(CGPoint(x: frame.midX, y: frame.midY))
  }

  /// Waits until the element's frame reads the same twice in a row, so the
  /// sheet has stopped scrolling before a tap.
  private static func waitUntilStill(_ element: XCUIElement, timeout: TimeInterval = 10) {
    let deadline = Date().addingTimeInterval(timeout)
    var last = element.frame
    var steady = 0
    while steady < 2 && Date() < deadline {
      Thread.sleep(forTimeInterval: 0.5)
      let now = element.frame
      steady = now == last ? steady + 1 : 0
      last = now
    }
  }
}
