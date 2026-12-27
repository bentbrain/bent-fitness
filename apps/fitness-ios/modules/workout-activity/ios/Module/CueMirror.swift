import Foundation
import HealthKit
import OSLog

/// Receives run cue messages through the workout session Apple Watch mirrors to this
/// iPhone, and sends back the answers. They arrive with the runner's wrist down, when
/// Watch Connectivity doesn't deliver.
@available(iOS 17.0, *)
final class CueMirror: NSObject, HKWorkoutSessionDelegate, @unchecked Sendable {
  typealias Answer = (_ fields: [String: Any], _ reply: @escaping ([String: Any]) -> Void) -> Void

  private let answer: Answer
  private let ended: () -> Void
  private let lock = NSLock()
  private var session: HKWorkoutSession?
  private let log = Logger(subsystem: "build.bent.fitness", category: "runCues")

  /// Set this up at launch: iOS can start the app in the background to hand it a session.
  init(health: HKHealthStore, ended: @escaping () -> Void, answer: @escaping Answer) {
    self.answer = answer
    self.ended = ended
    super.init()
    health.workoutSessionMirroringStartHandler = { [weak self] session in self?.use(session) }
  }

  /// Keeps the newest session. The Watch reconnects with a new one after a lost connection.
  private func use(_ session: HKWorkoutSession) {
    log.notice("Apple Watch is mirroring a run")
    lock.withLock { self.session = session }
    session.delegate = self
  }

  private func forget(_ ended: HKWorkoutSession) {
    lock.withLock {
      if session === ended { session = nil }
    }
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
    for frame in data.compactMap(CueFrame.init) where !frame.isAnswer {
      answer(frame.fields) { [log] fields in
        guard let data = CueFrame(id: frame.id, isAnswer: true, fields: fields).data else { return }
        workoutSession.sendToRemoteWorkoutSession(data: data) { sent, error in
          guard !sent else { return }
          log.notice("Couldn't answer a cue message: \(error?.localizedDescription ?? "unknown", privacy: .public)")
        }
      }
    }
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didDisconnectFromRemoteDeviceWithError error: Error?) {
    log.notice("The mirrored run disconnected: \(error?.localizedDescription ?? "ended", privacy: .public)")
    forget(workoutSession)
  }

  func workoutSession(
    _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
    from fromState: HKWorkoutSessionState, date: Date
  ) {
    guard toState == .ended else { return }
    forget(workoutSession)
    ended()
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    log.notice("The mirrored run failed: \(error.localizedDescription, privacy: .public)")
  }
}
