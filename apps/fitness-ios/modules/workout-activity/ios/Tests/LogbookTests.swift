import XCTest

@testable import FitnessRunProgress

final class LogbookTests: XCTestCase {
  func testSessionKindUsesTheAppsKind() {
    XCTAssertEqual(SessionKind.of(session: "a", planKind: "strength"), .a)
    XCTAssertEqual(SessionKind.of(session: "b", planKind: "strength"), .b)
    XCTAssertEqual(SessionKind.of(session: "c", planKind: "strength"), .c)
    XCTAssertEqual(SessionKind.of(session: "run", planKind: "run"), .run)
    XCTAssertEqual(SessionKind.of(session: "other", planKind: "strength"), .other)
  }

  func testSessionKindFallsBackToThePlanType() {
    XCTAssertEqual(SessionKind.of(session: nil, planKind: "run"), .run)
    XCTAssertEqual(SessionKind.of(session: nil, planKind: "strength"), .other)
    XCTAssertEqual(SessionKind.of(session: "unknown", planKind: "strength"), .other)
    XCTAssertEqual(SessionKind.of(session: "unknown", planKind: "run"), .run)
  }

  func testRestDaysHaveNoSession() {
    XCTAssertNil(SessionKind.of(session: nil, planKind: "rest"))
    XCTAssertNil(SessionKind.of(session: "a", planKind: "rest"))
  }

  func testPlanStatesFollowTheSnapshotStates() {
    XCTAssertEqual(PlanState(dayState: "planned"), .planned)
    XCTAssertEqual(PlanState(dayState: "inProgress"), .inProgress)
    XCTAssertEqual(PlanState(dayState: "done"), .done)
    XCTAssertEqual(PlanState(dayState: "missed"), .notRecorded)
    XCTAssertEqual(PlanState(dayState: "rest"), .rest)
  }

  func testPlanStatesFollowTheWatchExpression() {
    // The app picks the expression from the state alone (dayKet).
    XCTAssertEqual(PlanState(dayKet: "nudge"), .planned)
    XCTAssertEqual(PlanState(dayKet: "focus"), .inProgress)
    XCTAssertEqual(PlanState(dayKet: "celebrate"), .done)
    XCTAssertEqual(PlanState(dayKet: "default"), .notRecorded)
    XCTAssertEqual(PlanState(dayKet: "rest"), .rest)
  }

  func testLabelsAndTonesMatchTheSpec() {
    XCTAssertEqual(PlanState.allCases.map(\.label), [
      "Planned", "In progress", "Done", "Not recorded", "Skipped", "Rest day",
    ])
    XCTAssertEqual(PlanState.done.label(added: true), "Added, done")
    XCTAssertEqual(PlanState.planned.label(added: false), "Planned")
    XCTAssertEqual(PlanState.allCases.map(\.tone), [.muted, .emphasis, .done, .missed, .muted, .muted])
  }

  func testTodaySnapshotReadsTheSessionKind() throws {
    let snapshot = try TodayStore.decode(Data(todayJSON(session: #""session":"b","#).utf8))
    let plan = try XCTUnwrap(snapshot.days?.first?.plan)
    XCTAssertEqual(plan.session, "b")
    XCTAssertEqual(plan.sessionKind, .b)
    XCTAssertEqual(plan.planState, .planned)
  }

  func testTodaySnapshotWithoutTheSessionKindFallsBack() throws {
    let snapshot = try TodayStore.decode(Data(todayJSON(session: "").utf8))
    let plan = try XCTUnwrap(snapshot.days?.first?.plan)
    XCTAssertNil(plan.session)
    XCTAssertEqual(plan.sessionKind, .other)
  }

  func testTodaySnapshotReadsEachSession() throws {
    let sessions = #""sessions":[{"name":"Strength B","detail":"about 45 min · 6 exercises","state":"planned","#
      + #""session":"b"},{"name":"Easy run","detail":"5 km · 30:00","state":"done","session":"run","added":true}],"#
    let snapshot = try TodayStore.decode(Data(todayJSON(session: "", sessions: sessions).utf8))
    let day = try XCTUnwrap(snapshot.days?.first)
    XCTAssertEqual(day.daySessions.map(\.name), ["Strength B", "Easy run"])
    XCTAssertEqual(day.daySessions.map(\.planState), [.planned, .done])
    XCTAssertEqual(day.daySessions.map(\.sessionKind), [.b, .run])
    XCTAssertEqual(day.daySessions.map(\.added), [nil, true])
    XCTAssertEqual(day.daySessions.first?.detail, "about 45 min · 6 exercises")
    XCTAssertEqual(day.sessionsDone, 1)
  }

  func testAnUnplannedRepeatStaysOutOfTheDaysProgress() throws {
    let sessions = #""sessions":[{"name":"Strength A","detail":"18/18 sets","state":"done","session":"a"},"#
      + #"{"name":"Strength A","detail":"0/18 sets","state":"inProgress","session":"a","added":true,"unplanned":true}],"#
    let snapshot = try TodayStore.decode(Data(todayJSON(session: "", sessions: sessions).utf8))
    let day = try XCTUnwrap(snapshot.days?.first)
    XCTAssertEqual(day.daySessions.map(\.unplanned), [nil, true])
    XCTAssertEqual(day.plannedSessions.map(\.planState), [.done])
    XCTAssertEqual(day.sessionsDone, 1)
  }

  func testTodaySnapshotWithoutSessionsShowsThePlan() throws {
    let snapshot = try TodayStore.decode(Data(todayJSON(session: #""session":"b","#).utf8))
    let day = try XCTUnwrap(snapshot.days?.first)
    XCTAssertNil(day.sessions)
    XCTAssertEqual(
      day.daySessions, [TodaySnapshot.Session(name: "Strength B", detail: nil, state: "planned", session: "b")])
    XCTAssertEqual(day.sessionsDone, 0)
  }

  func testAnOlderRestDayHasNoSessions() throws {
    let json = todayJSON(session: "")
      .replacingOccurrences(of: #""kind":"strength","title":"Strength B""#, with: #""kind":"rest","title":"Rest day""#)
      .replacingOccurrences(of: #""state":"planned","status":"Planned""#, with: #""state":"rest","status":"Rest day""#)
    let day = try XCTUnwrap(try TodayStore.decode(Data(json.utf8)).days?.first)
    XCTAssertEqual(day.plan.planState, .rest)
    XCTAssertEqual(day.daySessions, [])
  }

  func testFoodRingsFollowTheAppsRatioOrTheTarget() throws {
    let snapshot = try TodayStore.decode(Data(todayJSON(session: "", calories: #","ratio":1.25"#).utf8))
    let food = try XCTUnwrap(snapshot.days?.first?.food)
    XCTAssertEqual(food.calories.ringRatio, 1.25)
    XCTAssertEqual(food.protein.ringRatio, 0.5)
  }

  func testTheFoodWidgetReadsTheChosenNutrientsWithATarget() throws {
    let nutrients = #""nutrients":[{"label":"Fibre","unit":"g","value":21,"target":30,"tone":"default"},"#
      + #"{"label":"Carbs","unit":"g","value":142,"target":null,"tone":"default"}]"#
    let json = todayJSON(session: "").replacingOccurrences(of: #""nutrients":[]"#, with: nutrients)
    let food = try XCTUnwrap(try TodayStore.decode(Data(json.utf8)).days?.first?.food)
    let all = food.readings(Set(FoodNutrient.allCases))
    XCTAssertEqual(all.map(\.nutrient), [.calories, .protein, .fibre])
    XCTAssertEqual(all.map(\.amount.value), [0, 60, 21])
    XCTAssertEqual(all.map(\.amount.ringRatio), [0, 0.5, 0.7])
    XCTAssertEqual(food.readings([.fibre, .calories]).map(\.nutrient), [.calories, .fibre])
    XCTAssertEqual(food.readings([.carbs]), [])
    XCTAssertEqual(food.readings([.fat]), [])
  }

  func testWatchSnapshotReadsTheSessionKind() throws {
    let json = #"{"version":1,"title":"Strength B","ket":"nudge","session":"b","#
      + #""plan":{"day":"2026-01-05","planRevision":1,"exercises":["Squat"]}}"#
    let snapshot = try JSONDecoder().decode(WorkoutSnapshot.self, from: Data(json.utf8))
    XCTAssertEqual(snapshot.sessionKind, .b)
  }

  func testWatchSnapshotWithoutTheSessionKindFallsBack() throws {
    let decode = { (json: String) in try JSONDecoder().decode(WorkoutSnapshot.self, from: Data(json.utf8)) }
    let strength = try decode(
      #"{"version":1,"title":"Strength A","ket":"nudge","plan":{"day":"2026-01-05","planRevision":1,"exercises":[]}}"#)
    XCTAssertEqual(strength.sessionKind, .other)
    let rest = try decode(#"{"version":1,"title":"Rest day","ket":"rest"}"#)
    XCTAssertNil(rest.sessionKind)
    let signedOut = try decode(#"{"version":1,"title":"Open byo.fitness on iPhone"}"#)
    XCTAssertNil(signedOut.sessionKind)
  }

  func testADayWithNothingToStartShowsOnlyTheAppsKind() throws {
    let decode = { (json: String) in try JSONDecoder().decode(WorkoutSnapshot.self, from: Data(json.utf8)) }
    let doneB = try decode(#"{"version":1,"title":"Strength B","ket":"celebrate","status":"Done","session":"b"}"#)
    XCTAssertEqual(doneB.sessionKind, .b)
    XCTAssertNil(doneB.extraStatus)
    let activeRest = try decode(
      #"{"version":1,"title":"Rest day","ket":"celebrate","status":"Activity recorded"}"#)
    XCTAssertNil(activeRest.sessionKind)
    XCTAssertEqual(activeRest.extraStatus, "Activity recorded")
  }

  private func todayJSON(session: String, sessions: String = "", calories: String = "") -> String {
    """
    {"version":1,"status":"signedIn","timezone":"Australia/Brisbane","days":[{"day":"2026-01-05",\
    "start":0,"end":86400000,"plan":{"kind":"strength","title":"Strength B",\(session)"detail":null,\
    "state":"planned","status":"Planned","pebble":"nudge"},\(sessions)"food":{"calories":{"label":"Calories",\
    "unit":"kcal","value":0,"target":2400,"tone":"default"\(calories)},"protein":{"label":"Protein","unit":"g",\
    "value":60,"target":120,"tone":"default"},"nutrients":[]},"links":{"week":"","food":""}}]}
    """
  }
}
