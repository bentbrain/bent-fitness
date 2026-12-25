import Foundation

/// Sending run details: each run carries what Health recorded during it once
/// a reply says Fitness stores them (records contract 11).
extension SyncEngine {
  struct Uploaded {
    var outcomes: [DeviceOutcome]
    var timezone: String?
    /// The reply said Fitness stores run details.
    var runDetails: Bool
  }

  /// Sends the earlier half, then the later one.
  func uploadHalves(
    _ samples: [HealthSample], expectedTimezone: String?, details: Bool
  ) async throws -> Uploaded {
    let half = samples.count / 2
    let first = try await upload(Array(samples[..<half]), expectedTimezone: expectedTimezone, details: details)
    let second = try await upload(Array(samples[half...]), expectedTimezone: expectedTimezone, details: details)
    return Uploaded(
      outcomes: first.outcomes + second.outcomes, timezone: second.timezone ?? first.timezone,
      runDetails: first.runDetails || second.runDetails)
  }

  /// Starts sending run details once a reply says Fitness stores them.
  func noteRunDetails(_ result: Uploaded, in state: inout SyncState) {
    if result.runDetails && state.runDetails == nil { state.runDetails = RunDetailsProgress() }
  }

  /// Asks Fitness whether it stores run details with a request that holds
  /// no samples, for a sync that had nothing to send.
  func probeRunDetails(_ state: inout SyncState) async throws {
    guard state.runDetails == nil, !workoutsPaused(state) else { return }
    do {
      let result = try await upload([], expectedTimezone: nil, probe: true)
      if let timezone = result.timezone { state.accountTimezone = timezone }
      noteRunDetails(result, in: &state)
    } catch let UploadFailure.needsCorrection(message) {
      pauseWorkouts(message, in: &state)
    }
    try await commit(state)
  }

  /// Sends every run since the cutoff again with its details, oldest first,
  /// once Fitness stores them and the app has asked for the Health types
  /// they read. Fitness already decided these runs, so their outcomes don't
  /// count in the run summary. A run Fitness accepted without a distance
  /// goes again too. Progress is kept after each request, so a stopped run
  /// picks up where it left off.
  func resendRunDetails(_ state: inout SyncState) async throws {
    guard var progress = state.runDetails, progress.resent != true, !workoutsPaused(state) else { return }
    guard try await read({ try await source.runDetailAccessAsked() }) else { return }
    let time = now()
    var from = max(progress.through ?? state.cutoff, state.cutoff)
    var ignored: [String: Int] = [:]
    while from < time {
      let end = min(from.addingTimeInterval(Double(limits.windowDays) * 86_400), time)
      let all = try await workouts(state, start: from, end: end)
      // A run whose distance can't be read yet holds the resend there, so
      // a later sync sends it and the runs after it.
      let waiting = all.firstIndex { eligibility($0, at: time) == .unknown }
      let runs = all[..<(waiting ?? all.endIndex)].filter { sent($0, at: time, in: state) }
      var rest = runs[...]
      while let last = rest.prefix(limits.detailedRuns).last {
        let chunk = Array(rest.prefix(limits.detailedRuns))
        rest = rest.dropFirst(chunk.count)
        do {
          let result = try await upload(chunk, expectedTimezone: nil, details: true)
          let withoutDistance = state.runsWithoutDistance
          apply(result.outcomes, sent: chunk, to: &state, counts: &ignored)
          state.runsWithoutDistance = withoutDistance
          if let timezone = result.timezone { state.accountTimezone = timezone }
        } catch let UploadFailure.needsCorrection(message) {
          pauseWorkouts(message, in: &state)
          try await commit(state)
          return
        }
        // Samples are read from their start onwards, so the next read
        // begins just after this run.
        progress.through = last.start.addingTimeInterval(0.001)
        state.runDetails = progress
        try await commit(state)
      }
      if let waiting {
        progress.through = all[waiting].start
        state.runDetails = progress
        try await commit(state)
        return
      }
      from = end
      progress.through = end
    }
    progress.resent = true
    state.runDetails = progress
    try await commit(state)
  }

  /// Sends the runs of the last few days again with their details. Health
  /// can add to a run after it is saved, and the Watch saves the effort
  /// score only once the runner rates the run, so Sync now picks up what an
  /// earlier sync couldn't read. Their outcomes don't count in the summary.
  func resendRecentRunDetails(_ state: inout SyncState) async throws {
    guard state.runDetails?.resent == true, !workoutsPaused(state) else { return }
    guard try await read({ try await source.runDetailAccessAsked() }) else { return }
    let time = now()
    let from = max(state.cutoff, time.addingTimeInterval(-limits.recentDetails))
    let runs = Array(
      try await workouts(state, start: from, end: time)
        .filter { sent($0, at: time, in: state) }
        .suffix(limits.detailedRuns))
    guard !runs.isEmpty else { return }
    var ignored: [String: Int] = [:]
    do {
      let result = try await upload(runs, expectedTimezone: nil, details: true)
      let withoutDistance = state.runsWithoutDistance
      apply(result.outcomes, sent: runs, to: &state, counts: &ignored)
      state.runsWithoutDistance = withoutDistance
      if let timezone = result.timezone { state.accountTimezone = timezone }
    } catch let UploadFailure.needsCorrection(message) {
      pauseWorkouts(message, in: &state)
    }
    try await commit(state)
  }

  /// The runs and walks the user chose to sync, by start.
  private func workouts(_ state: SyncState, start: Date, end: Date) async throws -> [HealthSample] {
    var found: [HealthSample] = []
    for kind in state.workoutImports {
      found += try await read { try await source.samples(kind, start: start, end: end) }
    }
    return found.sorted { $0.start < $1.start }
  }

  /// Requests here hold every workout type, so they wait and pause together.
  private func workoutsPaused(_ state: SyncState) -> Bool {
    state.workoutImports.contains { state.paused[$0] != nil }
  }

  private func pauseWorkouts(_ message: String, in state: inout SyncState) {
    for kind in state.workoutImports { state.paused[kind] = message }
  }

  /// Whether Fitness already decided this run: it can go now, or it went
  /// without a distance and no longer waits.
  private func sent(_ run: HealthSample, at time: Date, in state: SyncState) -> Bool {
    switch eligibility(run, at: time) {
    case .send: return true
    case .deferred(.distanceAccess): return state.deferred[run.id.uuidString.lowercased()] == nil
    default: return false
    }
  }
}
