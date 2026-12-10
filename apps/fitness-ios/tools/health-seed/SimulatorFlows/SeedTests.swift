import XCTest

/// Seeds the synthetic sample set. Health asks for write access the first
/// time; the test allows it. On a newly booted iOS 27.2 Simulator, Health
/// answers that first request only 11 to 15 minutes after boot, so the test
/// waits up to 9 minutes for it.
@MainActor
final class SeedTests: XCTestCase {
  func testSeedsSyntheticSamples() throws {
    let app = XCUIApplication()
    app.launch()
    HealthSheet.seed(app, timeout: 540)
    let status = app.staticTexts["status"]
    let seeded = NSPredicate(format: "label BEGINSWITH 'Seeded'")
    if XCTWaiter.wait(for: [expectation(for: seeded, evaluatedWith: status)], timeout: 60) != .completed {
      print("UI hierarchy:\n\(app.debugDescription)")
      XCTFail("Seeding did not finish: \(status.label)")
    }
  }
}
