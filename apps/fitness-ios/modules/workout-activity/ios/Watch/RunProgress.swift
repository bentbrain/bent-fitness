import Foundation

struct RunPlan: Codable, Equatable {
  let scope: String
  let voiceScope: String?
  let day: String
  let expiresAt: Double
  let distanceGoalMetres: Int?
  let run: Workout
  let planSessionId: String?
  let label: String?
  /// False when the runner keeps Apple Watch silent and iPhone speaks the cues.
  let watchSpeech: Bool?

  var speaksOnWatch: Bool { watchSpeech != false }

  struct Workout: Codable, Equatable {
    let name: String
    let steps: [Step]
  }

  struct Step: Codable, Equatable {
    enum Metric: String, Codable {
      case time, distance
    }

    struct Pace: Codable, Equatable {
      let fast: Int
      let slow: Int
    }

    let name: String
    let metric: Metric
    let target: Int
    let pace: Pace?

    private static func spokenAmount(_ amount: Int, _ unit: String) -> String {
      "\(amount) \(unit)\(amount == 1 ? "" : "s")"
    }

    var targetDescription: String {
      switch metric {
      case .time where target.isMultiple(of: 60):
        return Self.spokenAmount(target / 60, "minute")
      case .time:
        return Self.spokenAmount(target, "second")
      case .distance:
        return Self.spokenAmount(target, "metre")
      }
    }

    static func spokenPace(_ seconds: Int) -> String {
      let remainder = seconds % 60
      let minutes = seconds / 60
      if minutes == 0 { return spokenAmount(remainder, "second") }
      let base = spokenAmount(minutes, "minute")
      return remainder == 0 ? base : "\(base) \(spokenAmount(remainder, "second"))"
    }

    var instruction: String {
      guard let pace else { return "\(name). \(targetDescription)." }
      return "\(name). \(targetDescription). Aim for \(Self.spokenPace(pace.fast)) to \(Self.spokenPace(pace.slow)) per kilometre."
    }
  }

  var isCurrent: Bool {
    expiresAt > Date().timeIntervalSince1970 * 1000 && !run.steps.isEmpty
  }
}

/// The workout builder supplies pause-adjusted seconds and cumulative distance.
struct RunProgress: Codable {
  enum Cue: String, Codable {
    case faster = "Speed up a little."
    case slower = "Ease off a little."
    case onPace = "You're on pace."
  }

  enum StepEnding: String, Codable {
    case targetReached, runnerAdvanced, runEnded
  }

  struct RecordedStep: Codable {
    let index: Int
    let interval: DateInterval
    let seconds: Double
    let metres: Double
    let ending: StepEnding
  }

  private struct StepStart: Codable {
    let date: Date
    let seconds: Double
    let metres: Double
  }

  private(set) var index = 0
  private var startSeconds = 0.0
  private var startMetres = 0.0
  private var paceSeconds = 0.0
  private var paceMetres = 0.0
  private var lastCue: Cue?
  private var recording: StepStart?
  private var recordedSteps: [RecordedStep]?

  var segments: [RecordedStep] { recordedSteps ?? [] }

  mutating func beginRecording(at date: Date, seconds: Double = 0, metres: Double = 0) {
    guard recording == nil, segments.last?.index != index else { return }
    recording = StepStart(date: date, seconds: seconds, metres: metres)
  }

  mutating func endStep(at date: Date, seconds: Double, metres: Double, ending: StepEnding) {
    guard let start = recording else { return }
    recording = nil
    guard date > start.date, seconds > start.seconds || metres > start.metres else { return }
    if recordedSteps == nil { recordedSteps = [] }
    recordedSteps?.append(RecordedStep(index: index, interval: DateInterval(start: start.date, end: date),
      seconds: max(0, seconds - start.seconds), metres: max(0, metres - start.metres), ending: ending))
  }

  /// Ends the recorded steps at `end`, for a run finished after it really ended.
  /// Steps that began later go. `metres` is the run's distance at `end`, and
  /// `elapsed` gives the pause-adjusted seconds at a date.
  mutating func trim(to end: Date, metres: Double, elapsed: (Date) -> Double) {
    var metresLeft = metres
    recordedSteps = recordedSteps?.compactMap { step in
      defer { metresLeft = max(0, metresLeft - step.metres) }
      guard step.interval.end > end else { return step }
      guard step.interval.start < end else { return nil }
      return RecordedStep(
        index: step.index, interval: DateInterval(start: step.interval.start, end: end),
        seconds: max(0, step.seconds - (elapsed(step.interval.end) - elapsed(end))),
        metres: min(step.metres, metresLeft),
        ending: .runEnded)
    }
  }

  mutating func advance(at date: Date, seconds: Double, metres: Double, ending: StepEnding) {
    endStep(at: date, seconds: seconds, metres: metres, ending: ending)
    index += 1
    startSeconds = seconds
    startMetres = metres
    paceSeconds = seconds
    paceMetres = metres
    lastCue = nil
    beginRecording(at: date, seconds: seconds, metres: metres)
  }

  func remaining(_ step: RunPlan.Step, seconds: Double, metres: Double) -> Double {
    let progress = step.metric == .time ? seconds - startSeconds : metres - startMetres
    return max(0, Double(step.target) - max(0, progress))
  }

  /// The time and distance covered in the current step.
  func covered(seconds: Double, metres: Double) -> (seconds: Double, metres: Double) {
    (max(0, seconds - startSeconds), max(0, metres - startMetres))
  }

  func averagePace(seconds: Double, metres: Double) -> Double? {
    let time = seconds - startSeconds
    let distance = metres - startMetres
    guard time >= 5, distance >= 10 else { return nil }
    return time * 1000 / distance
  }

  /// Time in a step before its pace counts toward the halfway estimate.
  private static let measuredSeconds = 20.0
  /// Distance in a step before it counts as moving for the slowest-pace fallback.
  private static let movingMetres = 50.0

  /// The distance predicted from here to the end of the plan, or nil before the runner's
  /// pace can estimate it. Distance steps count their metres. Timed steps use, in order,
  /// the runner's pace in the current step, on steps with the same name, the middle of the
  /// step's target pace, or the slowest pace on any step so far.
  func metresLeft(_ steps: [RunPlan.Step], seconds: Double, metres: Double) -> Double? {
    guard steps.indices.contains(index) else { return nil }
    let current = covered(seconds: seconds, metres: metres)
    var measured = [String: (seconds: Double, metres: Double)]()
    var slowest: Double?
    func record(_ step: RunPlan.Step, seconds: Double, metres: Double) {
      guard seconds > 0 else { return }
      let key = Self.stepKey(step)
      let total = measured[key] ?? (0, 0)
      measured[key] = (total.seconds + seconds, total.metres + metres)
      if seconds >= Self.measuredSeconds, metres >= Self.movingMetres {
        slowest = min(slowest ?? .infinity, metres / seconds)
      }
    }
    for segment in segments where steps.indices.contains(segment.index) && segment.index != index {
      record(steps[segment.index], seconds: segment.seconds, metres: segment.metres)
    }
    let currentSpeed = current.seconds >= Self.measuredSeconds ? current.metres / current.seconds : nil
    record(steps[index], seconds: current.seconds, metres: current.metres)
    func speed(_ step: RunPlan.Step) -> Double? {
      if let total = measured[Self.stepKey(step)], total.seconds >= Self.measuredSeconds {
        return total.metres / total.seconds
      }
      if let pace = step.pace { return 2000 / Double(pace.fast + pace.slow) }
      return slowest
    }
    let step = steps[index]
    var left = remaining(step, seconds: seconds, metres: metres)
    if step.metric == .time {
      guard let speed = currentSpeed ?? speed(step) else { return nil }
      left *= speed
    }
    for later in steps.dropFirst(index + 1) {
      if later.metric == .distance {
        left += Double(later.target)
      } else {
        guard let speed = speed(later) else { return nil }
        left += Double(later.target) * speed
      }
    }
    return left
  }

  private static func stepKey(_ step: RunPlan.Step) -> String {
    step.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
  }

  mutating func paceCue(_ step: RunPlan.Step, seconds: Double, metres: Double) -> Cue? {
    guard let pace = step.pace, seconds - paceSeconds >= 20 else { return nil }
    let distance = metres - paceMetres
    // Wait for a meaningful distance sample before judging pace.
    guard distance >= 15 else { return nil }
    let measured = (seconds - paceSeconds) * 1000 / distance
    paceSeconds = seconds
    paceMetres = metres
    let cue: Cue
    if measured < Double(pace.fast) - 5 {
      cue = .slower
    } else if measured > Double(pace.slow) + 5 {
      cue = .faster
    } else {
      cue = .onPace
    }
    guard cue != lastCue else { return nil }
    lastCue = cue
    return cue
  }
}

/// Places the turnaround so a runner who retraces the route ends the run where it started.
struct HalfwayTracking: Codable {
  /// The planned distance of a run whose steps all end at a distance. A run with timed
  /// steps has none and estimates the distance left from the runner's pace.
  let goalMetres: Double?
  private(set) var announced = false
  private var detourStart: Double?
  // Checkpoints from before distance-based tracking have no detour total.
  private var detourMetres: Double?

  init(goalMetres: Int?) {
    self.goalMetres = goalMetres.map(Double.init)
  }

  /// Timed steps make the run's length depend on pace, so it uses the live estimate.
  /// A distance-only run uses its planned distance.
  init?(plan: RunPlan) {
    if plan.run.steps.contains(where: { $0.metric == .time }) {
      self.init(goalMetres: nil)
    } else if let goal = plan.distanceGoalMetres {
      self.init(goalMetres: goal)
    } else {
      return nil
    }
  }

  var paused: Bool { detourStart != nil }

  /// Workout distance along the route, leaving out each detour.
  func routeMetres(at metres: Double) -> Double {
    min(metres, detourStart ?? metres) - (detourMetres ?? 0)
  }

  /// Distance from here to the end of the run: the rest of the planned distance, or
  /// `estimate` from the runner's pace when the run has timed steps.
  func metresLeft(at metres: Double, estimate: Double?) -> Double? {
    goalMetres.map { max(0, $0 - metres) } ?? estimate
  }

  /// Workout distance until the turnaround, assuming the distance left shrinks as the
  /// route grows.
  func metresToTurnaround(at metres: Double, metresLeft: Double) -> Double {
    max(0, (metresLeft - routeMetres(at: metres)) / 2)
  }

  mutating func togglePause(at metres: Double) {
    guard !announced else { return }
    if let detourStart {
      detourMetres = (detourMetres ?? 0) + max(0, metres - detourStart)
      self.detourStart = nil
    } else {
      detourStart = metres
    }
  }

  /// Use the same cumulative distance as the Watch display, including on resume. The
  /// cue plays once the route covered reaches the distance left in the run. A runner
  /// waiting at the start has no route yet, even when no distance is predicted.
  mutating func takeCue(at metres: Double, metresLeft: Double?) -> String? {
    let route = routeMetres(at: metres)
    guard !announced, !paused, let metresLeft, route > 0, route >= metresLeft else { return nil }
    announced = true
    return "Halfway. Turn around here if you're retracing your route."
  }
}
