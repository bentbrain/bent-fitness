import Foundation
import HealthKit
import OSLog

/// Mirrors the run to iPhone, which gives run cues a route that works with the
/// runner's wrist down and starts byo.fitness on iPhone in the background when needed.
@MainActor
final class RunMirror {
  static let shared = RunMirror()

  /// Seconds between attempts to start mirroring.
  private static let retrySeconds = 5.0
  /// Seconds after which an attempt that never reported back is given up.
  private static let attemptSeconds = 40.0

  let route = MirrorRoute()
  private var session: HKWorkoutSession?
  private var attempt: (id: UUID, startedAt: Double)?
  private var nextAttemptAt = -Double.infinity
  private let log = Logger(subsystem: "build.bent.fitness", category: "runCues")

  /// Starts mirroring `session` unless it already mirrors, and calls `opened` once it does.
  /// Call this often: it spaces out its own attempts.
  func keep(_ session: HKWorkoutSession, opened: @escaping @MainActor () -> Void) {
    if self.session !== session {
      stop()
      self.session = session
    }
    let now = ProcessInfo.processInfo.systemUptime
    guard !route.isOpen, now >= nextAttemptAt else { return }
    if let attempt, now - attempt.startedAt < Self.attemptSeconds { return }
    let id = UUID()
    attempt = (id, now)
    session.startMirroringToCompanionDevice { [weak self] started, error in
      Task { @MainActor in
        guard let self, self.attempt?.id == id, self.session === session else { return }
        self.attempt = nil
        self.nextAttemptAt = ProcessInfo.processInfo.systemUptime + Self.retrySeconds
        guard started else {
          self.log.notice("Couldn't mirror the run: \(error?.localizedDescription ?? "unknown", privacy: .public)")
          return
        }
        self.log.notice("Mirroring the run to iPhone")
        self.route.transmit = { [weak self] data, sent in
          session.sendToRemoteWorkoutSession(data: data) { success, error in
            sent(success)
            guard !success else { return }
            Task { @MainActor in self?.sendFailed(session, error: error) }
          }
        }
        opened()
      }
    }
  }

  /// Forgets the run. Ending its session stops the mirroring.
  func stop() {
    session = nil
    attempt = nil
    nextAttemptAt = -Double.infinity
    route.transmit = nil
  }

  private func sendFailed(_ session: HKWorkoutSession, error: Error?) {
    guard self.session === session else { return }
    log.notice("Couldn't send through the mirrored run: \(error?.localizedDescription ?? "unknown", privacy: .public)")
    // The next `keep` starts mirroring again.
    route.transmit = nil
  }
}
