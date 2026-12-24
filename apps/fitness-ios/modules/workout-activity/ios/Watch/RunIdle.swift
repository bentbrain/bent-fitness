import Foundation

/// Notices a run its runner forgot to finish: when they last moved, when to
/// ask about it, and the end time a late finish can save.
struct RunIdle: Codable {
  /// Where and when the runner last moved.
  struct Stop: Codable, Equatable {
    let date: Date
    let metres: Double
  }

  /// Covering `movingMetres` within `movingSeconds` counts as moving, which
  /// a slow walk up a hill does. Steps around the house after a run stay below it.
  static let movingSeconds = 60.0
  static let movingMetres = 30.0
  /// Seconds without moving before the first reminder, once the steps are complete.
  static let waitAfterSteps = 300.0
  /// The same while steps are left or the run is paused, for a longer break.
  static let waitDuringRun = 600.0
  /// Seconds between the first reminder and the second, which is the last.
  static let askAgainAfter = 600.0
  /// Seconds after the last movement from which Finish offers that time.
  static let lateAfter = 300.0

  /// The last time the runner moved, or nil before they first do.
  private(set) var stop: Stop?
  /// True once the runner chose Still running, which ends the reminders for this run.
  private(set) var quiet = false
  private var asks = 0
  private var askedAt: Date?
  /// The latest rise in distance, which ends the movement seen within the window.
  private var risen: Stop?
  private var samples: [Stop] = []

  /// Whether the runner was asked and hasn't moved or answered since.
  var asking: Bool { asks > 0 && !quiet }

  /// Records the distance now covered.
  mutating func record(at date: Date, metres: Double) {
    if metres - (risen?.metres ?? 0) >= 3 { risen = Stop(date: date, metres: metres) }
    samples.removeAll { date.timeIntervalSince($0.date) > Self.movingSeconds }
    if samples.last.map({ date.timeIntervalSince($0.date) >= 5 }) ?? true {
      samples.append(Stop(date: date, metres: metres))
    }
    guard let first = samples.first, let risen, metres - first.metres >= Self.movingMetres else { return }
    moved(risen)
  }

  /// Counts a pause, a resume or a recovered run as movement. A run can't end
  /// before its last pause.
  mutating func restart(at date: Date, metres: Double) {
    samples = []
    guard stop != nil || metres > 0 else { return }
    moved(Stop(date: date, metres: metres))
  }

  /// Whether to remind the runner now. Each stop gets two reminders at most.
  mutating func takeReminder(at date: Date, stepsLeft: Bool, paused: Bool) -> Bool {
    guard !quiet, asks < 2, let stop else { return false }
    let wait = stepsLeft || paused ? Self.waitDuringRun : Self.waitAfterSteps
    let due = askedAt?.addingTimeInterval(Self.askAgainAfter) ?? stop.date.addingTimeInterval(wait)
    guard date >= due else { return false }
    asks += 1
    askedAt = date
    return true
  }

  /// The end a late finish offers, or nil while now is the right one.
  func earlierEnd(at date: Date) -> Stop? {
    guard let stop, date.timeIntervalSince(stop.date) >= Self.lateAfter else { return nil }
    return stop
  }

  mutating func keepRunning() {
    quiet = true
  }

  private mutating func moved(_ next: Stop) {
    stop = next
    asks = 0
    askedAt = nil
  }
}
