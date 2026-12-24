import Combine
import Foundation

/// Wakes iPhone when a workout is due to finish by itself, so the recording on
/// this Watch ends on time while the iPhone app is in the background. Watch
/// keeps running for the recording; without one, iPhone finishes the workout
/// the next time it opens.
@MainActor
final class StrengthFinishCheck {
  /// iPhone acts once the time has come, by its own clock.
  private static let margin = 5.0
  private static let retryAfter = 300.0

  private var due: Double?
  private var task: Task<Void, Never>?
  private var subscription: AnyCancellable?

  func bind(to connection: WatchConnection, strength: StrengthWorkout) {
    guard subscription == nil else { return }
    subscription = connection.$delivery.sink { [weak self, weak strength] delivery in
      self?.follow(delivery.snapshot?.workout, on: connection) { strength?.recording == true }
    }
  }

  private func follow(
    _ workout: WorkoutSnapshot.Workout?, on connection: WatchConnection, recording: @escaping @MainActor () -> Bool
  ) {
    guard workout?.finishBy != due else { return }
    task?.cancel()
    task = nil
    due = workout?.finishBy
    guard let workout, let due else { return }
    task = Task {
      var wait = max(0, due / 1000 - Date().timeIntervalSince1970) + Self.margin
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(wait))
        guard !Task.isCancelled else { return }
        if recording() { _ = await connection.fetchFreshSnapshot(workoutId: workout.workoutId) }
        wait = Self.retryAfter
      }
    }
  }
}
