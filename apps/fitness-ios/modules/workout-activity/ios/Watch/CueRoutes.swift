import Foundation

/// Why a run cue message got no answer.
enum CueFailure {
  /// It never reached iPhone.
  case undelivered
  /// iPhone may have received it.
  case unanswered
}

/// A way to send iPhone a run cue message and get its answer.
@MainActor
protocol CueRoute: AnyObject {
  var isOpen: Bool { get }
  func send(
    _ fields: [String: Any],
    answered: @escaping @MainActor ([String: Any]) -> Void,
    failed: @escaping @MainActor (CueFailure) -> Void)
}

/// Sends each message over every open route at once and keeps the first answer.
///
/// Watch Connectivity only reaches iPhone while byo.fitness is in front on the Watch, so
/// it stops when the runner lowers their wrist. The mirrored workout session keeps
/// working then. iPhone recognizes a message it already has by its cue ID or time.
@MainActor
final class CueRoutes {
  private let routes: [CueRoute]

  init(_ routes: [CueRoute]) {
    self.routes = routes
  }

  var isOpen: Bool { routes.contains { $0.isOpen } }

  /// Calls `answered` with the first answer, or `failed` once no open route can bring
  /// one: `undelivered` only when the message reached iPhone on none of them.
  func send(
    _ fields: [String: Any],
    answered: @escaping @MainActor ([String: Any]) -> Void = { _ in },
    failed: @escaping @MainActor (CueFailure) -> Void = { _ in }
  ) {
    let open = routes.filter(\.isOpen)
    guard !open.isEmpty else {
      failed(.undelivered)
      return
    }
    var waiting = open.count
    var settled = false
    var result = CueFailure.undelivered
    for route in open {
      route.send(fields) { answer in
        guard !settled else { return }
        settled = true
        answered(answer)
      } failed: { failure in
        waiting -= 1
        if failure == .unanswered { result = .unanswered }
        guard !settled, waiting == 0 else { return }
        settled = true
        failed(result)
      }
    }
  }
}

/// Matches answers to messages sent through the mirrored workout session.
@MainActor
final class MirrorRoute: CueRoute {
  /// Sends data to iPhone and reports whether it was sent. Set while the session mirrors.
  typealias Transmit = (Data, _ sent: @escaping @Sendable (Bool) -> Void) -> Void

  var transmit: Transmit?
  var isOpen: Bool { transmit != nil }

  private let answerSeconds: Double
  private var pending: [String: (answered: @MainActor ([String: Any]) -> Void, failed: @MainActor (CueFailure) -> Void)] = [:]

  /// - Parameter answerSeconds: How long to wait for an answer. A session can also drop
  ///   data without reporting an error.
  init(answerSeconds: Double = 6) {
    self.answerSeconds = answerSeconds
  }

  func send(
    _ fields: [String: Any],
    answered: @escaping @MainActor ([String: Any]) -> Void,
    failed: @escaping @MainActor (CueFailure) -> Void
  ) {
    let id = UUID().uuidString
    guard let transmit, let data = CueFrame(id: id, isAnswer: false, fields: fields).data else {
      failed(.undelivered)
      return
    }
    pending[id] = (answered, failed)
    transmit(data) { [weak self] sent in
      guard !sent else { return }
      Task { @MainActor in self?.fail(id, .undelivered) }
    }
    Task { [weak self, answerSeconds] in
      try? await Task.sleep(for: .seconds(answerSeconds))
      self?.fail(id, .unanswered)
    }
  }

  func receive(_ data: Data) {
    guard let frame = CueFrame(data), frame.isAnswer else { return }
    pending.removeValue(forKey: frame.id)?.answered(frame.fields)
  }

  private func fail(_ id: String, _ failure: CueFailure) {
    pending.removeValue(forKey: id)?.failed(failure)
  }
}
