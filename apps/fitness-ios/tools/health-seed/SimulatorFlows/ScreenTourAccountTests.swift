import XCTest

/// Account checks that run with the screen tour's harness and setup.
extension ScreenTourTests {
  /// An export's file is deleted once Fitness ends the sign-in, even while
  /// its share sheet is open. `FITNESS_EXPORTS_DIR` names the app's export
  /// folder on this Mac; without it the check is skipped.
  func testExportFileGoesWhenSignInEnds() async throws {
    let environment = ProcessInfo.processInfo.environment
    guard let exports = environment["FITNESS_EXPORTS_DIR"], let origin = environment["FITNESS_SIM_ORIGIN"],
      let end = URL(string: "\(origin)/__end-sign-ins")
    else {
      throw XCTSkip("Set FITNESS_EXPORTS_DIR and FITNESS_SIM_ORIGIN to check export cleanup.")
    }
    let files = {
      ((try? FileManager.default.subpathsOfDirectory(atPath: exports)) ?? []).filter { $0.hasSuffix(".json") }
    }
    app.launch()
    if element("sign-in").waitForExistence(timeout: 30) { element("sign-in").tap() }
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), app.debugDescription)
    openTab("Settings")
    let export = try XCTUnwrap(scrollTo(suffix: "export-account"), "Settings has no export row.")
    export.tap()
    let written = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in !files().isEmpty }, object: nil)
    let wrote = await XCTWaiter.fulfillment(of: [written], timeout: 60)
    XCTAssertEqual(wrote, .completed, "The export file was never written.")
    // The share sheet is open on the export before the sign-in ends.
    let sheet = app.otherElements["ActivityListView"]
    XCTAssertTrue(sheet.waitForExistence(timeout: 30), "The share sheet never opened: \(app.debugDescription)")
    capture("export-01-sheet")

    // Fitness ends the sign-in. The app finds out when it next syncs, as it
    // does on coming back to the foreground, with the sheet still open.
    var request = URLRequest(url: end)
    request.httpMethod = "POST"
    request.timeoutInterval = 10
    let (_, response) = try await URLSession.shared.data(for: request)
    XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204, "The harness didn't end the sign-in.")
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()

    // The app signs out, and the export file goes.
    XCTAssertTrue(
      element("sign-in").waitForExistence(timeout: 60), "The app stayed signed in: \(app.debugDescription)")
    let cleared = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in files().isEmpty }, object: nil)
    let gone = await XCTWaiter.fulfillment(of: [cleared], timeout: 60)
    XCTAssertEqual(gone, .completed, "The export file stayed after the sign-in ended: \(files())")
    capture("export-02-cleared")
  }
}
