import Foundation

/// What the Watch does with the run the runner chose to start, once it has asked iPhone for
/// the latest plan. A run starts only while the latest plan still has it, unchanged.
enum RunStartCheck: Equatable {
  /// iPhone loaded the plan from Fitness and it still has this run. Start the latest copy,
  /// which carries the current sign-in and cue settings.
  case start(RunPlan)
  /// The latest plan doesn't have this run for today, or belongs to another account.
  case removed
  /// The latest plan has this session with other steps, name or distance.
  case changed
  /// iPhone couldn't load the plan from Fitness or has a plan change Fitness hasn't saved,
  /// and its copy still has this run or doesn't list today's runs. Start anyway starts the
  /// copy it holds: iPhone's latest when that matches, which carries the current sign-in.
  case unconfirmed(RunPlan)
  /// iPhone has a workout in progress, which it finishes before a run starts.
  case workoutInProgress

  /// Decides from the run the Watch showed (`chosen`), the newest snapshot it has (`latest`)
  /// and whether iPhone loaded that snapshot's plan from Fitness (`confirmed`).
  static func decide(chosen: RunPlan, latest: WorkoutSnapshot?, confirmed: Bool) -> RunStartCheck {
    guard let latest else { return .unconfirmed(chosen) }
    if latest.workout != nil { return .workoutInProgress }
    // A plan change iPhone hasn't sent to Fitness leaves the plan unconfirmed.
    let confirmed = confirmed && !latest.hasUnsentPlan
    // Today is another day for the account, such as after a time zone change.
    if let runsDay = latest.runsDay, runsDay != chosen.day { return .removed }
    // A snapshot from before iPhone loaded the plan says nothing about today's runs.
    guard latest.listsRuns(on: chosen.day) else { return .unconfirmed(chosen) }
    // iPhone's copy leaves out a run Fitness changed behind a plan change it hasn't saved.
    let missing: RunStartCheck = latest.changedRun(chosen) ? .changed : .removed
    guard let first = latest.running, first.isCurrent, first.day == chosen.day else { return missing }
    guard let sameAccount = first.sameAccount(as: chosen) else { return .unconfirmed(chosen) }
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
      guard latest.runsDay != nil else { return .unconfirmed(chosen) }
      // They name every run's session when the day has more than one.
      guard let id = chosen.planSessionId?.lowercased(),
        latest.runSessionIds?.contains(where: { $0.lowercased() == id }) == true
      else { return missing }
      return confirmed ? .start(chosen) : .unconfirmed(chosen)
    }
    guard current.samePlan(as: chosen) else { return .changed }
    return confirmed ? .start(current) : .unconfirmed(current)
  }

  /// What the Watch says when it won't start the run, or nil when it starts or asks first.
  var refusal: String? {
    switch self {
    case .removed: return "This run isn't in today's plan any more."
    case .changed: return "Today's run changed. Check it, then start again."
    case .workoutInProgress: return "Finish the workout in progress on iPhone, then start the run."
    case .start, .unconfirmed: return nil
    }
  }

  /// Why the Watch won't start `run`, when the newest snapshot shows it was removed or changed.
  static func refusal(of run: RunPlan, latest: WorkoutSnapshot?) -> String? {
    decide(chosen: run, latest: latest, confirmed: true).refusal
  }
}

extension WorkoutSnapshot {
  /// The id of the record that holds the plan.
  static let settingsId = "00000000-0000-4000-8000-000000000001"

  /// Whether iPhone has a plan change that hasn't reached Fitness.
  var hasUnsentPlan: Bool {
    pendingWorkoutIds?.contains { $0.lowercased() == Self.settingsId } == true
  }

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
