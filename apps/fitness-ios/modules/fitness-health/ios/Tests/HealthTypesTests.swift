import Foundation
import HealthKit
import XCTest
@testable import FitnessHealthTypes

/// HealthKit raises an exception, which ends the app, when a request or
/// status check names a workout route without workouts. These tests check
/// the app's real type sets, and that every HealthKit authorization call in
/// the module uses one of them.
final class HealthTypesTests: XCTestCase {
  /// Whether HealthKit accepts the set: a workout route needs workouts.
  private func namesWorkoutsWithTheRoute(_ types: Set<HKObjectType>) -> Bool {
    !types.contains(HKSeriesType.workoutRoute()) || types.contains(HKObjectType.workoutType())
  }

  func testEveryCheckedSetNamesWorkoutsWithTheRoute() {
    for check in HealthTypes.Check.allCases {
      XCTAssertTrue(namesWorkoutsWithTheRoute(check.types), "\(check) names a workout route without workouts")
    }
    XCTAssertTrue(HealthTypes.Check.access.types.contains(HKSeriesType.workoutRoute()))
    XCTAssertTrue(HealthTypes.Check.accessAsked.types.contains(HKSeriesType.workoutRoute()))
    XCTAssertEqual(HealthTypes.Check.accessAsked.types, HealthTypes.Check.readRun.types)
  }

  func testStrengthMatchAllowsStartingTheWatchALittleLater() {
    let start = Date(timeIntervalSince1970: 1700000000)
    let phone = DateInterval(start: start, duration: 1800)
    XCTAssertTrue(HealthTypes.sameStrengthSession(phone, DateInterval(start: start.addingTimeInterval(90), duration: 1700)))
    XCTAssertFalse(HealthTypes.sameStrengthSession(phone, DateInterval(start: start.addingTimeInterval(1500), duration: 1800)))
    XCTAssertFalse(HealthTypes.sameStrengthSession(phone, DateInterval(start: start, duration: 60)))
  }

  func testSaveOnlyRunsMatchEachRecordingOnceOnItsAccountDay() {
    var recorded = HealthTypes.RecordedRuns()
    recorded.add(day: "2026-12-01", seconds: 1807, km: 5.03)
    XCTAssertFalse(recorded.takeMatch(day: "2026-12-02", seconds: 1800, km: 5))
    XCTAssertFalse(recorded.takeMatch(day: "2026-12-01", seconds: 2100, km: 5))
    XCTAssertFalse(recorded.takeMatch(day: "2026-12-01", seconds: 1800, km: 6))
    XCTAssertTrue(recorded.takeMatch(day: "2026-12-01", seconds: 1800, km: 5))
    XCTAssertFalse(recorded.takeMatch(day: "2026-12-01", seconds: 1800, km: 5))
  }

  func testNutritionAndWorkoutPermissionsAreIndependent() {
    let nutrition = Set(HealthTypes.nutrition.values.map { $0 as HKSampleType })
    XCTAssertEqual(nutrition.count, 5)
    XCTAssertEqual(HealthTypes.Check.writeFood.writes, nutrition)
    XCTAssertTrue(HealthTypes.Check.writeFood.types.isEmpty)
    XCTAssertTrue(HealthTypes.Check.readFood.writes.isEmpty)
    XCTAssertEqual(HealthTypes.Check.writeStrength.writes, [HealthTypes.workouts])
    XCTAssertEqual(HealthTypes.Check.writeRun.writes, [HealthTypes.workouts, HealthTypes.distance])
    XCTAssertFalse(HealthTypes.Check.readRun.types.contains(HealthTypes.bodyMass))
  }

  /// The run detail types on their own, as the status check once named
  /// them, fail the rule.
  func testTheRuleCatchesTheRouteWithoutWorkouts() {
    XCTAssertFalse(namesWorkoutsWithTheRoute(HealthTypes.runDetailTypes))
    XCTAssertTrue(namesWorkoutsWithTheRoute(HealthTypes.runDetailTypes.union([HKObjectType.workoutType()])))
  }

  /// HealthKit calls that ask about a set of types, in their callback and
  /// async spellings.
  private static let callNames = [
    "requestAuthorization", "getRequestStatusForAuthorization", "statusForAuthorizationRequest",
    "getEarliestAuthorizedSampleDate", "earliestAuthorizedSampleDate",
  ]
  /// A set from `HealthTypes.Check`, named in the call or passed in as a
  /// `HealthTypes.Check` parameter.
  private static let checkedPattern = #"^(toShare: (?:\[\]|check\.writes), read|for): (HealthTypes\.Check\.\w+|check)\.types$"#

  /// The calls in this source that ask HealthKit about a set of types, and
  /// whether each uses a checked set. Photos' own `requestAuthorization`, for
  /// saving share cards, isn't a HealthKit call.
  private func calls(in source: String) throws -> [(arguments: String, checked: Bool)] {
    let call = try NSRegularExpression(
      pattern: #"(?<!\bPHPhotoLibrary\.)\b("# + Self.callNames.joined(separator: "|") + #")\(([^)]*)\)"#
    )
    let checked = try NSRegularExpression(pattern: Self.checkedPattern)
    let text = source as NSString
    return call.matches(in: source, range: NSRange(location: 0, length: text.length)).map { match in
      let arguments = text.substring(with: match.range(at: 2))
      let found = checked.firstMatch(in: arguments, range: NSRange(location: 0, length: (arguments as NSString).length))
      let name = found.map { (arguments as NSString).substring(with: $0.range(at: 2)) }
      let fromParameter = name == "check" && source.contains("_ check: HealthTypes.Check")
      return (arguments, name?.hasPrefix("HealthTypes.Check.") == true || fromParameter)
    }
  }

  func testTheScanFindsEverySpellingAndRejectsUncheckedSets() throws {
    let unchecked = [
      "store.getRequestStatusForAuthorization(toShare: [], read: HealthTypes.runDetailTypes) { _, _ in }",
      "try await store.statusForAuthorizationRequest(toShare: [], read: HealthTypes.runDetailTypes)",
      "try await store.requestAuthorization(toShare: [], read: [HealthTypes.route])",
      "try await store.earliestAuthorizedSampleDate(for: [HealthTypes.route])",
    ]
    for source in unchecked {
      XCTAssertEqual(try calls(in: source).map(\.checked), [false], source)
    }
    let checked = "try await store.statusForAuthorizationRequest(toShare: [], read: HealthTypes.Check.accessAsked.types)"
    XCTAssertEqual(try calls(in: checked).map(\.checked), [true])
    XCTAssertTrue(try calls(in: "await PHPhotoLibrary.requestAuthorization(for: .addOnly)").isEmpty)
    XCTAssertEqual(
      try calls(in: "try await storeForPHPhotoLibrary.requestAuthorization(toShare: [], read: types)").map(\.checked),
      [false]
    )
  }

  /// Every authorization request, status check and limited-history lookup
  /// in the module asks about a set from `HealthTypes.Check`.
  func testEveryAuthorizationCallUsesACheckedSet() throws {
    let module = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    var found = 0
    for folder in ["Core", "Platform", "Module"] {
      let directory = module.appendingPathComponent(folder)
      let files = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: nil)?
        .compactMap { $0 as? URL } ?? []
      XCTAssertFalse(files.isEmpty, folder)
      for file in files where file.pathExtension == "swift" {
        for call in try calls(in: String(contentsOf: file, encoding: .utf8)) {
          found += 1
          XCTAssertTrue(call.checked, "\(file.path) asks HealthKit about \(call.arguments)")
        }
      }
    }
    XCTAssertEqual(found, 3, "The module's HealthKit authorization calls")
  }
}
