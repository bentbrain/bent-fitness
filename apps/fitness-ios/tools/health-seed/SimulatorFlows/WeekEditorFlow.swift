import XCTest

extension SyncFlowTests {
  /// Next week has editable sessions even when today's workout is locked.
  func testWeekEditorShowsSelectableSessions() throws {
    let app = XCUIApplication(bundleIdentifier: Self.appId)
    try signIn(app)
    let edit = element(app, "week-edit")
    try require(edit.waitForExistence(timeout: 30), "Week has no Edit week button.")
    edit.tap()
    let next = element(app, "week-edit-next")
    try require(next.waitForExistence(timeout: 5), "Edit week did not open.")
    next.tap()

    let session = app.cells.containing(
      NSPredicate(format: "label BEGINSWITH 'Strength ' AND label CONTAINS ', Mon '")
    ).firstMatch
    try require(
      session.waitForExistence(timeout: 5) && session.isHittable,
      "Edit week has no visible Monday strength session.\n\(app.debugDescription)")
    try require(element(app, "week-schedule").isHittable, "The schedule link is hidden below the list.")
    let screenshot = XCTAttachment(screenshot: app.screenshot())
    screenshot.name = "Edit week"
    screenshot.lifetime = .keepAlways
    add(screenshot)
    session.tap()
    let duplicate = element(app, "week-duplicate")
    try require(duplicate.wait(for: \.isEnabled, toEqual: true, timeout: 5),
                "Selecting Monday's session did not enable Duplicate.\n\(app.debugDescription)")
    duplicate.tap()
    let undo = element(app, "week-undo")
    try require(undo.wait(for: \.isEnabled, toEqual: true, timeout: 5),
                "Duplicating the session did not create a draft edit.")
    undo.tap()
    try require(undo.wait(for: \.isEnabled, toEqual: false, timeout: 5), "Undo did not restore the original draft.")
    element(app, "week-edit-cancel").tap()
  }
}
