import Foundation

/// Compare the selected run with updates already received on the Watch.
enum RunStartCheck: Equatable {
  /// Use the matching copy with the latest sign-in and cue settings.
  case start(RunPlan)
  /// The latest plan doesn't have this run for today, or belongs to another account.
  case removed
  /// The latest plan has this session with other steps, name or distance.
  case changed
  /// iPhone has a workout in progress, which it finishes before a run starts.
  case workoutInProgress

  static func decide(chosen: RunPlan, latest: WorkoutSnapshot?) -> RunStartCheck {
    guard let latest else { return .start(chosen) }
    if latest.workout != nil { return .workoutInProgress }
    // Today is another day for the account, such as after a time zone change.
    if let runsDay = latest.runsDay, runsDay != chosen.day { return .removed }
    // A snapshot from before iPhone loaded the plan says nothing about today's runs.
    guard latest.listsRuns(on: chosen.day) else { return .start(chosen) }
    // iPhone's copy leaves out a run Fitness changed behind a plan change it hasn't saved.
    let missing: RunStartCheck = latest.changedRun(chosen) ? .changed : .removed
    guard let first = latest.running, first.isCurrent, first.day == chosen.day else { return missing }
    guard let sameAccount = first.sameAccount(as: chosen) else { return .start(chosen) }
    guard sameAccount else { return .removed }
    let current: RunPlan
    if first.sameSession(as: chosen) {
      current = first
    } else if let runs = latest.runningOptions {
      // Another of today's runs comes first, and the snapshot carries every run's steps.
      guard let match = runs.first(where: { $0.sameSession(as: chosen) }), match.isCurrent else { return missing }
      current = match
    } else {
      // Older iPhone builds send only the first run.
      guard latest.runsDay != nil else { return .start(chosen) }
      // They name every run's session when the day has more than one.
      guard let id = chosen.planSessionId?.lowercased(),
        latest.runSessionIds?.contains(where: { $0.lowercased() == id }) == true
      else { return missing }
      return .start(chosen)
    }
    guard current.samePlan(as: chosen) else { return .changed }
    return .start(current)
  }

  /// What the Watch says when it won't start the run, or nil when it starts.
  var refusal: String? {
    switch self {
    case .removed: return "This run isn't in today's plan any more."
    case .changed: return "Today's run changed. Check it, then start again."
    case .workoutInProgress: return "Finish the workout in progress on iPhone, then start the run."
    case .start: return nil
    }
  }
}

extension WorkoutSnapshot {
  /// Whether this snapshot lists the planned runs for `day`, so a run it leaves out was removed.
  func listsRuns(on day: String) -> Bool {
    running != nil || runsDay == day
  }

  /// Whether Fitness still has `run`'s session today, for the same account, with other steps.
  func changedRun(_ run: RunPlan) -> Bool {
    let sameAccount = voiceScope != nil && run.voiceScope != nil ? voiceScope == run.voiceScope : scope == run.scope
    guard sameAccount, runsDay == run.day else { return false }
    let id = (run.planSessionId ?? RunPlan.regularSessionId).lowercased()
    return changedRunSessionIds?.contains { $0.lowercased() == id } == true
  }
}

extension RunPlan {
  /// The same planned session on the same day. A run without an id is the day's regular
  /// session: before sessions had ids, a day had only that one.
  func sameSession(as other: RunPlan) -> Bool {
    day == other.day
      && (planSessionId ?? Self.regularSessionId).lowercased()
        == (other.planSessionId ?? Self.regularSessionId).lowercased()
  }

  /// The id Fitness gives each day's regular session.
  static let regularSessionId = "00000000-0000-4000-8000-000000000070"

  /// Whether both plans come from the same account. The voice scope stays with an account
  /// when iPhone reopens; the sign-in scope changes then. Nil when neither can tell.
  func sameAccount(as other: RunPlan) -> Bool? {
    if let voiceScope, let otherVoice = other.voiceScope { return voiceScope == otherVoice }
    return scope == other.scope ? true : nil
  }

  /// The same name, steps and halfway distance, which decide what the run records and says,
  /// as `sameRunPlan` in `@bent/fitness-contracts` compares them on iPhone. iPhone sends the
  /// halfway distance whether the plan writes it out or sums the steps, and leaves out repeat
  /// grouping. The label can number runs that share a name, so it doesn't count.
  func samePlan(as other: RunPlan) -> Bool {
    run == other.run && distanceGoalMetres == other.distanceGoalMetres
  }
}
