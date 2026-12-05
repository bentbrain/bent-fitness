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

  /// Sends every run since the cutoff again with its details, oldest first,
  /// once Fitness stores them. Fitness already decided these runs, so their
  /// outcomes don't count in the run summary. Progress is kept after each
  /// request, so a stopped run picks up where it left off.
  func resendRunDetails(_ state: inout SyncState) async throws {
    guard var progress = state.runDetails, progress.resent != true, state.paused[.run] == nil else { return }
    let time = now()
    var from = max(progress.through ?? state.cutoff, state.cutoff)
    var ignored: [String: Int] = [:]
    while from < time {
      let end = min(from.addingTimeInterval(Double(limits.windowDays) * 86_400), time)
      let runs = try await read { [from] in try await source.samples(.run, start: from, end: end) }
        .filter { eligibility($0, at: time) == .send }
        .sorted { $0.start < $1.start }
      var rest = runs[...]
      while let last = rest.prefix(limits.detailedRuns).last {
        let chunk = Array(rest.prefix(limits.detailedRuns))
        rest = rest.dropFirst(chunk.count)
        do {
          let result = try await upload(chunk, expectedTimezone: nil, details: true)
          apply(result.outcomes, sent: chunk, to: &state, counts: &ignored)
          if let timezone = result.timezone { state.accountTimezone = timezone }
        } catch let UploadFailure.needsCorrection(message) {
          state.paused[.run] = message
          try await commit(state)
          return
        }
        // Samples are read from their start onwards, so the next read
        // begins just after this run.
        progress.through = last.start.addingTimeInterval(0.001)
        state.runDetails = progress
        try await commit(state)
      }
      from = end
      progress.through = end
    }
    progress.resent = true
    state.runDetails = progress
    try await commit(state)
  }
}
