import Foundation

/// What the Watch does with the run the runner chose to start, once it has asked iPhone for
/// the latest plan. A run starts only while the latest plan still has it, unchanged.
enum RunStartCheck: Equatable {
  /// iPhone loaded the plan from Fitness and it still has this run. Start the latest copy,
  /// which carries the current sign-in and cue settings.
  case start(RunPlan)
  /// The latest plan doesn't have this run for today.
  case removed
  /// The latest plan has this session with other steps, name or distance.
  case changed
  /// iPhone couldn't load the plan from Fitness, and its copy still has this run.
  case unconfirmed

  /// Decides from the run the Watch showed (`chosen`), the newest snapshot it has (`latest`)
  /// and whether iPhone loaded that snapshot's plan from Fitness (`confirmed`).
  static func decide(chosen: RunPlan, latest: WorkoutSnapshot?, confirmed: Bool) -> RunStartCheck {
    guard let latest else { return .unconfirmed }
    guard let current = latest.running, current.isCurrent, current.sameSession(as: chosen) else {
      return .removed
    }
    guard current.samePlan(as: chosen) else { return .changed }
    return confirmed ? .start(current) : .unconfirmed
  }
}

extension RunPlan {
  /// The same planned session on the same day. Plans from before sessions had ids match by name.
  func sameSession(as other: RunPlan) -> Bool {
    guard day == other.day else { return false }
    if planSessionId != nil || other.planSessionId != nil {
      return planSessionId?.lowercased() == other.planSessionId?.lowercased()
    }
    return run.name == other.run.name
  }

  /// The same name, steps and halfway distance, which decide what the run records and says.
  func samePlan(as other: RunPlan) -> Bool {
    run == other.run && label == other.label && distanceGoalMetres == other.distanceGoalMetres
  }
}
