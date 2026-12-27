import XCTest

/// The sign-in, onboarding, Settings and About screens, with the screen tour's harness and setup.
extension ScreenTourTests {
  /// Opens Settings from the account button in the Week tab's header.
  /// Tapping Week first returns its stack to the week.
  func openSettings() {
    openTab("Week")
    let button = element("open-settings")
    if button.waitForExistence(timeout: 20) { button.tap() }
    sleep(2)
  }

  /// The sign-in screen and onboarding. It needs an account with no plan:
  /// reset the harness with `POST /__reset?settings=none` and set
  /// `FITNESS_TOUR_ONBOARDING`. Without it the tour is skipped, so the rest
  /// of the class runs on a seeded harness.
  func testOnboardingTour() throws {
    guard ProcessInfo.processInfo.environment["FITNESS_TOUR_ONBOARDING"] != nil else {
      throw XCTSkip("Reset the harness with POST /__reset?settings=none and set FITNESS_TOUR_ONBOARDING to capture onboarding.")
    }
    app.launch()
    XCTAssertTrue(element("sign-in").waitForExistence(timeout: 30), "The sign-in screen is missing.")
    capture("onboarding-01-sign-in")
    app.swipeUp()
    capture("onboarding-02-sign-in-end")
    XCTAssertTrue(tap("sign-in"), "The sign-in screen has no Sign in button.")
    XCTAssertTrue(element("screen-onboarding").waitForExistence(timeout: 90), "Onboarding is missing.")
    capture("onboarding-03-start")
    let goal = element("setup-goal")
    XCTAssertTrue(goal.waitForExistence(timeout: 10), "Onboarding has no Goal field.")
    goal.tap()
    goal.typeText("Build strength consistently")
    XCTAssertTrue(tap("setup-continue"), "Onboarding has no Continue button.")
    XCTAssertTrue(element("setup-path-template").waitForExistence(timeout: 10), "Onboarding has no template choice.")
    capture("onboarding-04-choose")
    XCTAssertTrue(tap("setup-path-template"), "Onboarding has no Start from a template button.")
    capture("onboarding-05-templates")
    let use = try XCTUnwrap(scrollTo(suffix: "use-template-gentle-start"), "Onboarding has no Gentle start template.")
    capture("onboarding-06-end")
    use.tap()
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), "Setting up the plan did not open the tabs.")
  }

  /// Settings from top to bottom, About with its demos replayed, and the
  /// repeating week opened at a routine and with a new routine.
  func testSettingsTour() throws {
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    // Settings opens from the header, so the tab bar has room for every tab and needs no More tab.
    XCTAssertFalse(app.tabBars.buttons["Settings"].exists, "Settings is still a tab.")
    XCTAssertFalse(app.tabBars.buttons["More"].exists, "The tab bar shows a More tab.")
    XCTAssertTrue(app.tabBars.buttons["Search"].exists, "Search is missing beside the tab bar.")
    capture("settings-00-tab-bar")
    openSettings()
    capture("settings-01-top")
    for (index, section) in ["routines", "planning-profile", "your-equipment", "open-about"].enumerated() {
      let target = element(section)
      XCTAssertTrue(target.waitForExistence(timeout: 5), "Settings has no \(section).")
      reveal(target)
      capture(String(format: "settings-%02d-%@", index + 2, section))
    }

    XCTAssertTrue(tap("open-about"), "Settings has no About row.")
    XCTAssertTrue(element("screen-about").waitForExistence(timeout: 10), "About is missing.")
    capture("about-01-status")
    reveal(element("about-sessions"))
    capture("about-02-sessions")
    reveal(element("motion-demos"))
    XCTAssertTrue(tap("motion-open-day-replay"), "About has no Replay for opening a day.")
    capture("about-03-motion")
    reveal(element("motion-sheet"))
    let sheetReplay = element("motion-sheet-replay")
    XCTAssertTrue(sheetReplay.waitForExistence(timeout: 5), "About has no Replay for the sheet.")
    if !sheetReplay.isHittable { app.swipeUp() }
    sheetReplay.tap()
    // The sheet stays expanded for 1.2 seconds: capture once its 380 ms spring settles.
    usleep(500_000)
    capture("about-04-sheet-expanded", settle: 0)
    reveal(element("motion-set-done"))
    XCTAssertTrue(tap("motion-rest-done-replay"), "About has no Replay for the rest timer.")
    sleep(2)
    capture("about-05-motion-end")
    back()

    openSettings()
    let routine = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH %@", "open-routine-")).firstMatch
    XCTAssertTrue(routine.waitForExistence(timeout: 5), "Settings has no routine rows.")
    reveal(routine)
    routine.tap()
    sleep(2)
    capture("settings-06-routine")
    back()
    XCTAssertTrue(tap("new-routine"), "Settings has no New routine row.")
    sleep(2)
    capture("settings-07-new-routine")
    back()
    let discard = app.alerts.buttons["Discard"]
    if discard.waitForExistence(timeout: 5) { discard.tap() }
    sleep(1)
    let week = try XCTUnwrap(scrollTo(suffix: "open-plan-settings"), "Settings has no repeating week.")
    week.tap()
    sleep(2)
    capture("settings-08-repeating-week")
    reveal(element("rotation-preview"))
    capture("settings-09-rotation-preview")
    back()

    // Muting the Watch saves as the switch moves, so it stays on when Settings opens again.
    let mute = try XCTUnwrap(scrollTo(suffix: "mute-watch"), "Settings has no switch that mutes Apple Watch.")
    reveal(mute)
    capture("settings-10-audio")
    mute.tap()
    sleep(1)
    back()
    openSettings()
    let muted = try XCTUnwrap(scrollTo(suffix: "mute-watch"), "Settings has no switch that mutes Apple Watch.")
    reveal(muted)
    capture("settings-11-audio-muted")
    XCTAssertEqual(muted.value as? String, "1", "Settings did not keep the Watch muted.")
  }
}
