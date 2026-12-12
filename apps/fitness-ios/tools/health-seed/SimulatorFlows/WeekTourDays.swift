import XCTest

/// The Week tour's day taps: each day opens its sheet, and the tour captures
/// one run day with its run and one strength day with its plan.
extension ScreenTourTests {
  /// The action `id` inside the day sheet, scrolled into reach, if the day has it.
  func sheetAction(_ id: String, in sheet: XCUIElement) -> XCUIElement? {
    let action = sheet.descendants(matching: .any)[id].firstMatch
    guard action.exists else { return nil }
    for _ in 0..<4 where !action.isHittable { sheet.swipeUp() }
    return action
  }

  /// Waits for the element `id` on the screen a day's action opens, and
  /// fails naming the day and that screen when it doesn't appear.
  func opened(_ id: String, _ screen: String, from day: String) -> Bool {
    if element(id).waitForExistence(timeout: 10) { return true }
    XCTFail("Tapping \(day)'s action didn't open \(screen).")
    return false
  }

  /// Captures the run form and the exercise details in a strength day's sheet.
  func tourWeekDays() -> Bool {
    // The compact strip updates the plan inline. Exercise the full list's day sheets here.
    let toggle = element("week-toggle")
    if toggle.exists && toggle.label == "Full week" { toggle.tap() }
    let days = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "week-day-"))
    var (sawPlan, sawRun) = (false, false)
    for index in 0..<min(days.count, 7) where !(sawPlan && sawRun) {
      let day = days.element(boundBy: index)
      guard day.exists else { continue }
      // The day's name, read before its sheet covers the week.
      let name = day.identifier
      day.tap()
      // A day tap opens the day's sheet. Its actions are looked up inside the
      // sheet, since the day panel under it shows some of the same buttons.
      let sheet = element("day-sheet-expanded")
      guard sheet.waitForExistence(timeout: 5) else {
        XCTFail("Tapping \(name) didn't open the day sheet.")
        continue
      }
      sleep(1)
      if !sawRun, let run = sheetAction("record-run", in: sheet) {
        capture("week-04-run-day")
        run.tap()
        guard opened("run-form", "the run form", from: name) else { return false }
        sawRun = true
        sleep(1)
        capture("week-05-run")
        app.swipeUp()
        capture("week-06-run-form")
        back()
      } else {
        if !sawPlan, sheet.descendants(matching: .any)["day-exercises"].exists {
          capture("week-07-strength-day")
          guard let exercise = sheetAction("plan-toggle-0", in: sheet) else {
            XCTFail("No exercise in \(name)'s workout plan.")
            return false
          }
          capture("week-08-plan")
          exercise.tap()
          let details = sheet.descendants(matching: .any)["plan-details-0"].firstMatch
          guard details.waitForExistence(timeout: 5) else {
            XCTFail("Tapping \(name)'s first exercise didn't show its details.")
            return false
          }
          sawPlan = true
          sheet.swipeUp()
          capture("week-09-plan-exercises")
        }
        for _ in 0..<4 where sheet.exists {
          sheet.swipeDown(velocity: .fast)
          if sheet.waitForNonExistence(timeout: 1) { break }
        }
      }
    }
    if !(sawRun || sawPlan) {
      XCTFail("No Week day showed a run or workout plan for week-04 to week-09.")
    }
    return sawRun || sawPlan
  }
}
