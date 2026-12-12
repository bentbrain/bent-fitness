import Foundation

struct WorkoutSnapshot: Decodable {
  let running: RunPlan?
  /// The day whose planned runs this snapshot lists. Older iPhone builds leave it out.
  let runsDay: String?
  /// The session ids of that day's runs, when it has more than one.
  let runSessionIds: [String]?
  /// Every run of that day, when it has more than one. Older iPhone builds send only `running`.
  let runningOptions: [RunPlan]?
  /// The session ids of runs Fitness has with other steps than iPhone's copy, which leaves them
  /// out while a plan change on iPhone waits for Fitness.
  let changedRunSessionIds: [String]?
  let version: Int
  let scope: String?
  /// The account's voice scope, which stays the same when iPhone reopens.
  let voiceScope: String?
  let identity: String?
  let title: String
  let status: String?
  let ket: String?
  /// The session's colour, "a", "b", "c", "run" or "other". Older iPhone builds leave it out.
  let session: String?
  let plan: Plan?
  let workout: Workout?
  let cloudLoaded: Bool?
  let finishedWorkoutIds: [String]?
  let finishedWorkoutTimes: [String: Double]?
  let finishedWorkoutsTruncated: Bool?
  let pendingWorkoutIds: [String]?
  let food: Food?

  struct Food: Decodable {
    let end: Double
    let calories: FoodAmount
    let protein: FoodAmount
    let nutrients: [FoodAmount]
  }

  struct FoodAmount: Decodable {
    let label: String
    let unit: String
    let value: Double
    let target: Double?
  }

  struct Plan: Decodable {
    let day: String
    let planRevision: Int
    let exercises: [String]
  }

  struct Workout: Decodable {
    let workoutId: String
    let revision: Int
    let units: String
    let completed: Int
    let total: Int
    let restUntil: Double?
    let hold: Hold?
    let next: SetTarget?
  }

  struct Hold: Decodable {
    let exercise: String
    let phases: [Phase]
  }

  struct Phase: Decodable {
    let title: String
    let endsAt: Double
  }

  struct SetTarget: Decodable {
    let exerciseIndex: Int
    let setIndex: Int
    let count: Int
    let name: String
    let value: Double
    let side: Bool
    let right: Double?
    let timed: Bool
    let weight: Weight?

    /// Use the current edits, including unequal targets or an early stop on either side.
    func amountLabel(value: Double, right: Double) -> String {
      func amount(_ number: Double) -> String {
        if timed { return "\(number.formatted()) s" }
        return "\(number.formatted()) \(number == 1 ? "rep" : "reps")"
      }
      guard side else { return amount(value) }
      if value == right { return "\(amount(value)) each" }
      return "L \(amount(value)) · R \(amount(right))"
    }
  }

  struct Weight: Decodable {
    let label: String
    let value: Double
    let maximum: Double
    let step: Double
  }
}

extension WorkoutSnapshot {
  /// The colour of today's session or the workout in progress. Without the
  /// app's kind, a workout or a strength plan is Other and a run is Run. A day
  /// with nothing to start shows the app's kind only, so a rest day, even one
  /// with activity recorded, has none.
  var sessionKind: SessionKind? {
    if workout != nil || plan != nil { return SessionKind.of(session: session, planKind: "strength") }
    if running != nil { return SessionKind.of(session: session, planKind: "run") }
    guard ket != nil, ket != "rest", let session else { return nil }
    return SessionKind(rawValue: session)
  }

  /// Words the status circle doesn't say, such as an active rest day's "Activity recorded".
  var extraStatus: String? {
    guard let status, status != PlanState(dayKet: ket).label else { return nil }
    return status
  }
}

struct WorkoutCommand: Encodable, Equatable {
  let action: String
  var day: String?
  var planRevision: Int?
  var workoutId: String?
  var revision: Int?
  var exerciseIndex: Int?
  var setIndex: Int?
  var units: String?
  var weight: Double?
  var value: Double?
  var right: Double?

  static func start(_ plan: WorkoutSnapshot.Plan) -> Self {
    Self(action: "start", day: plan.day, planRevision: plan.planRevision)
  }

  static func workout(_ action: String, _ workout: WorkoutSnapshot.Workout) -> Self {
    Self(action: action, workoutId: workout.workoutId, revision: workout.revision)
  }

  static func set(
    _ action: String, _ workout: WorkoutSnapshot.Workout, _ set: WorkoutSnapshot.SetTarget
  ) -> Self {
    var command = Self.workout(action, workout)
    command.exerciseIndex = set.exerciseIndex
    command.setIndex = set.setIndex
    return command
  }
}

struct WorkoutRequest: Encodable {
  let version = 1
  let id = UUID().uuidString.lowercased()
  let scope: String
  let identity: String
  let command: WorkoutCommand
}
