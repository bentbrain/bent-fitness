import Foundation

/// Sending run details: each run carries what Health recorded during it once
/// a reply says Fitness stores them (records contract 11). Once a reply says
/// Fitness also stores the workout's total distance (records contract 18),
/// every run goes again with its details, so earlier runs gain it too.
extension SyncEngine {
  struct Uploaded {
    var outcomes: [DeviceOutcome]
    var timezone: String?
    /// The reply said Fitness stores run details.
    var runDetails = false
    /// The reply said Fitness stores the workout's total distance in them.
    var workoutDistance = false
  }

  /// Sends the earlier half, then the later one. The halves say Fitness
  /// stores the workout's distance only when both do, since a half Fitness
  /// stored under an earlier contract left the distance out.
  func uploadHalves(
    _ samples: [HealthSample], expectedTimezone: String?, details: Bool
  ) async throws -> Uploaded {
    let half = samples.count / 2
    let first = try await upload(Array(samples[..<half]), expectedTimezone: expectedTimezone, details: details)
    let second = try await upload(Array(samples[half...]), expectedTimezone: expectedTimezone, details: details)
    return Uploaded(
      outcomes: first.outcomes + second.outcomes, timezone: second.timezone ?? first.timezone,
      runDetails: first.runDetails || second.runDetails,
      workoutDistance: first.workoutDistance && second.workoutDistance)
  }

  /// Starts sending run details once a reply says Fitness stores them, and
  /// sending every run again once a reply says Fitness stores the workout's
  /// total distance in them. When no run has gone again with its details
  /// yet, that first resend carries the distance, so there's no second one.
  func noteRunDetails(_ result: Uploaded, in state: inout SyncState) {
    if result.workoutDistance && state.workoutDistance == nil {
      let covered = state.runDetails.map { $0.resent != true && $0.through == nil } ?? true
      state.workoutDistance = RunDetailsProgress(resent: covered ? true : nil)
    }
    if result.runDetails && state.runDetails == nil { state.runDetails = RunDetailsProgress() }
  }

  /// Asks Fitness whether it stores run details, and the workout's total
  /// distance in them, with a request that holds no samples, for a sync that
  /// had nothing to send.
  func probeRunDetails(_ state: inout SyncState) async throws {
    guard state.runDetails == nil || state.workoutDistance == nil, state.paused[.run] == nil else { return }
    do {
      let result = try await upload([], expectedTimezone: nil, probe: true)
      if let timezone = result.timezone { state.accountTimezone = timezone }
      noteRunDetails(result, in: &state)
    } catch let UploadFailure.needsCorrection(message) {
      state.paused[.run] = message
    }
    try await commit(state)
  }

  /// Sends every run since the cutoff again with its details, oldest first,
  /// once Fitness stores them and the app has asked for the Health types
  /// they read: `\.runDetails` once Fitness stores run details, then
  /// `\.workoutDistance` once it stores the workout's total distance in
  /// them. Fitness already decided these runs, so their outcomes don't count
  /// in the run summary. A run Fitness accepted without a distance goes
  /// again too. Progress is kept after each request, so a stopped run picks
  /// up where it left off, and each resend runs once per account.
  func resendRunDetails(
    _ state: inout SyncState, _ resend: WritableKeyPath<SyncState, RunDetailsProgress?>
  ) async throws {
    guard var progress = state[keyPath: resend], progress.resent != true, state.paused[.run] == nil else { return }
    guard try await read({ try await source.runDetailAccessAsked() }) else { return }
    let time = now()
    var from = max(progress.through ?? state.cutoff, state.cutoff)
    var ignored: [String: Int] = [:]
    while from < time {
      let end = min(from.addingTimeInterval(Double(limits.windowDays) * 86_400), time)
      let all = try await read { [from] in try await source.samples(.run, start: from, end: end) }
        .sorted { $0.start < $1.start }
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
          noteRunDetails(result, in: &state)
        } catch let UploadFailure.needsCorrection(message) {
          state.paused[.run] = message
          try await commit(state)
          return
        }
        // Samples are read from their start onwards, so the next read
        // begins just after this run.
        progress.through = last.start.addingTimeInterval(0.001)
        state[keyPath: resend] = progress
        try await commit(state)
      }
      if let waiting {
        progress.through = all[waiting].start
        state[keyPath: resend] = progress
        try await commit(state)
        return
      }
      from = end
      progress.through = end
    }
    progress.resent = true
    state[keyPath: resend] = progress
    try await commit(state)
  }

  /// Sends the runs of the last few days again with their details. Health
  /// can add to a run after it is saved, and the Watch saves the effort
  /// score only once the runner rates the run, so Sync now picks up what an
  /// earlier sync couldn't read. Their outcomes don't count in the summary.
  /// Returns whether a request went.
  @discardableResult
  func resendRecentRunDetails(_ state: inout SyncState) async throws -> Bool {
    guard state.runDetails?.resent == true, state.paused[.run] == nil else { return false }
    guard try await read({ try await source.runDetailAccessAsked() }) else { return false }
    let time = now()
    let from = max(state.cutoff, time.addingTimeInterval(-limits.recentDetails))
    let runs = Array(
      try await read { try await source.samples(.run, start: from, end: time) }
        .sorted { $0.start < $1.start }
        .filter { sent($0, at: time, in: state) }
        .suffix(limits.detailedRuns))
    guard !runs.isEmpty else { return false }
    var ignored: [String: Int] = [:]
    do {
      let result = try await upload(runs, expectedTimezone: nil, details: true)
      let withoutDistance = state.runsWithoutDistance
      apply(result.outcomes, sent: runs, to: &state, counts: &ignored)
      state.runsWithoutDistance = withoutDistance
      if let timezone = result.timezone { state.accountTimezone = timezone }
      noteRunDetails(result, in: &state)
    } catch let UploadFailure.needsCorrection(message) {
      state.paused[.run] = message
    }
    try await commit(state)
    return true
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
