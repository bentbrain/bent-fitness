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

/// Splits the remaining run distance between the outbound route and its return.
struct HalfwayTracking: Codable {
  let goalMetres: Double
  private(set) var announced = false
  private var detourStart: Double?
  // Checkpoints from before distance-based tracking have no detour total.
  private var detourMetres: Double?

  init(goalMetres: Int) {
    self.goalMetres = Double(goalMetres)
  }

  var paused: Bool { detourStart != nil }

  /// Count each detour once, then split the rest evenly between out and back.
  var turnaroundMetres: Double { (goalMetres + (detourMetres ?? 0)) / 2 }

  mutating func togglePause(at metres: Double) {
    guard !announced else { return }
    if let detourStart {
      detourMetres = (detourMetres ?? 0) + max(0, metres - detourStart)
      self.detourStart = nil
    } else {
      detourStart = metres
    }
  }

  /// Use the same cumulative distance as the Watch display, including on resume.
  mutating func takeCue(at metres: Double) -> String? {
    guard !announced, !paused, metres >= turnaroundMetres else { return nil }
    announced = true
    return "Halfway. Turn around here if you're retracing your route."
  }
}
