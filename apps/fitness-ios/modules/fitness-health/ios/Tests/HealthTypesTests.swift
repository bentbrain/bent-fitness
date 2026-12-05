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
    XCTAssertEqual(HealthTypes.Check.accessAsked.types, HealthTypes.Check.access.types)
  }

  /// The run detail types on their own, as the status check once named
  /// them, fail the rule.
  func testTheRuleCatchesTheRouteWithoutWorkouts() {
    XCTAssertFalse(namesWorkoutsWithTheRoute(HealthTypes.runDetailTypes))
    XCTAssertTrue(namesWorkoutsWithTheRoute(HealthTypes.runDetailTypes.union([HKObjectType.workoutType()])))
  }

  /// Every authorization request, status check and limited-history lookup
  /// in the module asks about a set from `HealthTypes.Check`.
  func testEveryAuthorizationCallUsesACheckedSet() throws {
    let module = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let call = try NSRegularExpression(
      pattern: #"\b(requestAuthorization|getRequestStatusForAuthorization|getEarliestAuthorizedSampleDate)\(([^)]*)\)"#)
    // A set from `HealthTypes.Check`, named in the call or passed in as a
    // `HealthTypes.Check` parameter.
    let checked = try NSRegularExpression(
      pattern: #"^(toShare: \[\], read|for): (HealthTypes\.Check\.\w+|check)\.types$"#)
    let checkParameter = "_ check: HealthTypes.Check"
    var calls = 0
    for folder in ["Core", "Platform", "Module"] {
      let directory = module.appendingPathComponent(folder)
      let files = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: nil)?
        .compactMap { $0 as? URL } ?? []
      XCTAssertFalse(files.isEmpty, folder)
      for file in files where file.pathExtension == "swift" {
        let source = try String(contentsOf: file, encoding: .utf8)
        let range = NSRange(source.startIndex..., in: source)
        for match in call.matches(in: source, range: range) {
          calls += 1
          let arguments = (source as NSString).substring(with: match.range(at: 2))
          let argumentsRange = NSRange(arguments.startIndex..., in: arguments)
          let found = checked.firstMatch(in: arguments, range: argumentsRange)
          let name = found.map { (arguments as NSString).substring(with: $0.range(at: 2)) }
          let fromParameter = name == "check" && source.contains(checkParameter)
          XCTAssertTrue(
            name?.hasPrefix("HealthTypes.Check.") == true || fromParameter,
            "\(file.path) asks HealthKit about \(arguments)")
        }
      }
    }
    XCTAssertEqual(calls, 3, "The module's HealthKit authorization calls")
  }
}
