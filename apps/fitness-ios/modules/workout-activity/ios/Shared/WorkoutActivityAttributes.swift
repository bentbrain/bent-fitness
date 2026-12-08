import ActivityKit
import Foundation

/// The workout Live Activity's data. The app module and the widget extension
/// both compile this file, so ActivityKit matches their types by name.
public struct WorkoutActivityAttributes: ActivityAttributes {
  /// The changing part: the current set, and the rest or hold counting down.
  public struct ContentState: Codable, Hashable {
    /// "lift", "rest", "ready" or "hold".
    public var phase: String
    public var title: String
    public var exercise: String
    public var detail: String
    public var doneTitle: String
    public var doneDetail: String
    public var completed: Int
    public var total: Int
    public var timerStart: Date?
    public var timerEnd: Date?
    /// When a whole hold ends, after its get-ready and switch phases.
    public var finalEnd: Date?
    /// The session's colour, "a", "b", "c" or "other". It changes with the
    /// account's routines, so it travels with each update. Content from an
    /// older build leaves it out and shows Other.
    public var session: String?
    /// During a hold, the set alone, "Set 2 of 3", for the one line beside
    /// the running timer. Content from an older build leaves it out and
    /// shows the full detail.
    public var setLabel: String?

    public init(
      phase: String, title: String, exercise: String, detail: String, doneTitle: String, doneDetail: String,
      completed: Int, total: Int, timerStart: Date?, timerEnd: Date?, finalEnd: Date?, session: String? = nil,
      setLabel: String? = nil
    ) {
      self.phase = phase
      self.title = title
      self.exercise = exercise
      self.detail = detail
      self.doneTitle = doneTitle
      self.doneDetail = doneDetail
      self.completed = completed
      self.total = total
      self.timerStart = timerStart
      self.timerEnd = timerEnd
      self.finalEnd = finalEnd
      self.session = session
      self.setLabel = setLabel
    }

    /// The session's colour. A workout is always a session, never a rest day.
    public var sessionKind: SessionKind { SessionKind.of(session: session, planKind: "strength") ?? .other }

    /// The countdown's interval, when a rest or hold is running.
    public var timer: ClosedRange<Date>? {
      guard let start = timerStart, let end = timerEnd, start < end else { return nil }
      return start...end
    }

    /// The countdown to the end of a whole hold.
    public var finalTimer: ClosedRange<Date>? {
      guard let start = timerStart, let end = finalEnd, start < end else { return nil }
      return start...end
    }
  }

  public var workoutId: String
  public var workoutName: String
  public var startedAt: Date

  public init(workoutId: String, workoutName: String, startedAt: Date) {
    self.workoutId = workoutId
    self.workoutName = workoutName
    self.startedAt = startedAt
  }
}
