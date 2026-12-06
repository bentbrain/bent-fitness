import Foundation

/// Times the cues around each step change.
///
/// - The next step is announced `lead` seconds before the current step ends, so the
///   runner knows its target as it starts. A step shorter than `lead` seconds twice
///   over moves the announcement to its halfway point, and a step shorter than
///   `shortestStep` seconds leaves the next step's announcement for the change.
/// - The announcement starts at least `latest` seconds before the change, counting
///   the time left of any announcement it would queue behind. When the runner
///   reaches that point first, after a pause, a jump in pace or a long cue, the next
///   step is announced in full at the change instead.
/// - Taps count down the final `taps` seconds of every step, including the last, and
///   never in the first second of a step, where they would run into the change tap.
/// - A pause re-arms the announcement: it plays again on resuming while at least
///   `latest` seconds remain, and otherwise at the change.
/// - The change stays silent only when the announcement was spoken and not cut
///   off. With Voice off, or after cancelled speech, the change speaks the step.
/// - The halfway cue waits through a step's final `holdOtherCues` seconds for one
///   step change, then plays at the next sample, even in a short step's final seconds.
///
/// Time steps count down by their elapsed time. Distance steps project the time
/// left from the step's own pace once it is measured, then the pace of recent
/// kilometres, and otherwise from `fallbackPace`.
struct RunStepCountdown: Equatable {
  enum Event: Equatable {
    /// Announce the next step now.
    case announceNext
    /// Tap with this many seconds left.
    case tap(Int)
  }

  /// Seconds before the change that the next step is announced.
  static let lead = 15.0
  /// The latest the announcement may start, in seconds before the change.
  static let latest = 8.0
  /// The shortest step, in seconds, that announces the next step before it ends.
  static let shortestStep = 20.0
  /// Seconds left at each countdown tap.
  static let taps = [3, 2, 1]
  /// Seconds into a step before a countdown tap can play.
  static let firstTapAfter = 1.0
  /// Seconds before the change when other cues wait for it, so they don't play over the countdown.
  static let holdOtherCues = 4.0
  /// The pace, in seconds per kilometre, that projects a distance step while the
  /// runner's own pace is unknown: 15 seconds is then about 42 metres.
  static let fallbackPace = 360.0
  /// The step's own pace counts once it covers this many seconds and metres.
  static let paceSeconds = 15.0
  static let paceMetres = 50.0
  /// Paces outside this range, in seconds per kilometre, come from a poor GPS signal.
  static let plausiblePace = 120.0...900.0
  /// A generous estimate of the time a spoken cue takes, per word.
  static let secondsPerWord = 0.4

  /// The step these cues belong to.
  private(set) var index = 0
  /// True once the next step has been announced during this one, with or without speech.
  private(set) var announcedNext = false
  /// True while that announcement's speech stands: spoken and not cancelled.
  private var spokeNext = false
  private var lowestTap: Int?
  private var lastSecondsLeft: Double?
  /// The run time when the announcements spoken so far should finish.
  private var speechEnds = 0.0
  /// The step whose change the halfway cue waits for, once it has had to wait.
  private var halfwayHeldBy: Int?

  /// Seconds left in a step. `stepSeconds` and `stepMetres` are what the runner
  /// has covered in it so far; `recentPace` is the pace of recent kilometres.
  static func secondsLeft(
    _ step: RunPlan.Step, remaining: Double, stepSeconds: Double, stepMetres: Double, recentPace: Double?
  ) -> Double {
    guard step.metric == .distance else { return max(0, remaining) }
    return max(0, remaining) * pace(stepSeconds: stepSeconds, stepMetres: stepMetres, recentPace: recentPace) / 1000
  }

  /// Seconds per kilometre used to project a distance step.
  static func pace(stepSeconds: Double, stepMetres: Double, recentPace: Double?) -> Double {
    if stepSeconds >= paceSeconds, stepMetres >= paceMetres {
      let own = stepSeconds * 1000 / stepMetres
      if plausiblePace.contains(own) { return own }
    }
    if let recentPace, plausiblePace.contains(recentPace) { return recentPace }
    return fallbackPace
  }

  /// Seconds before the change that this step announces the next one, or nil when
  /// the step is too short. `elapsed` and `secondsLeft` together give its length.
  static func announcementLead(elapsed: Double, secondsLeft: Double) -> Double? {
    let length = max(0, elapsed) + max(0, secondsLeft)
    guard length >= shortestStep else { return nil }
    return min(lead, length / 2)
  }

  /// Records an announcement spoken at run time `seconds`. It plays after any still speaking.
  mutating func spoke(_ text: String, at seconds: Double) {
    let words = text.split(whereSeparator: \.isWhitespace).count
    speechEnds = max(speechEnds, seconds) + Double(words) * Self.secondsPerWord
  }

  /// Records the latest sample of step `index`, which has `elapsed` seconds behind
  /// it and `secondsLeft` ahead, at run time `seconds`, and returns the cues to play
  /// now. Call it only while the run is moving.
  mutating func update(index: Int, elapsed: Double, secondsLeft: Double, hasNext: Bool, at seconds: Double) -> [Event] {
    if index != self.index { self = RunStepCountdown(index: index, speechEnds: speechEnds, halfwayHeldBy: halfwayHeldBy) }
    var events: [Event] = []
    // An announcement queued behind another starts once that one ends.
    if hasNext, !announcedNext, secondsLeft - max(0, speechEnds - seconds) >= Self.latest,
      let lead = Self.announcementLead(elapsed: elapsed, secondsLeft: secondsLeft), secondsLeft <= lead {
      announcedNext = true
      events.append(.announceNext)
    }
    // One tap per sample, for the lowest second crossed since the last one.
    if let last = lastSecondsLeft, elapsed >= Self.firstTapAfter,
      let tap = Self.taps.filter({ last > Double($0) && secondsLeft <= Double($0) && $0 < (lowestTap ?? .max) }).min() {
      lowestTap = tap
      events.append(.tap(tap))
    }
    lastSecondsLeft = secondsLeft
    return events
  }

  /// Records that the next step's announcement was spoken.
  mutating func spokeNextStep() {
    spokeNext = announcedNext
  }

  /// Records that speech stopped, so nothing queued or spoken still stands.
  mutating func speechStopped() {
    spokeNext = false
    speechEnds = 0
  }

  /// Re-arms the announcement after a pause, which also stops speech.
  mutating func pause() {
    announcedNext = false
    speechStopped()
  }

  /// True when step `index` has spoken the step that follows it, so the change stays silent.
  func spokeNext(during index: Int) -> Bool {
    spokeNext && self.index == index
  }

  /// True in the final seconds of a step, when other cues wait for the change.
  static func holdsOtherCues(secondsLeft: Double) -> Bool {
    secondsLeft <= holdOtherCues
  }

  /// Whether the halfway cue, due now in step `index`, waits for that step's change.
  /// It waits for one change only, so a run of short steps can't hold it for long.
  mutating func holdsHalfway(index: Int, secondsLeft: Double) -> Bool {
    guard Self.holdsOtherCues(secondsLeft: secondsLeft), (halfwayHeldBy ?? index) == index else { return false }
    halfwayHeldBy = index
    return true
  }

  /// Seconds until the next spoken step cue: the next step's early announcement, or
  /// the full cue at the change when it plays there. Zero while other cues wait for
  /// the change, and nil when nothing is spoken before the step after this one.
  func stepCueIn(index: Int, elapsed: Double, secondsLeft: Double, hasNext: Bool) -> Double? {
    if Self.holdsOtherCues(secondsLeft: secondsLeft) { return 0 }
    // The last step ends with "Run steps complete."
    guard hasNext else { return secondsLeft }
    if spokeNext(during: index) { return nil }
    if secondsLeft >= Self.latest, let lead = Self.announcementLead(elapsed: elapsed, secondsLeft: secondsLeft) {
      return max(0, secondsLeft - lead)
    }
    return secondsLeft
  }

  private init(index: Int, speechEnds: Double, halfwayHeldBy: Int?) {
    self.index = index
    self.speechEnds = speechEnds
    self.halfwayHeldBy = halfwayHeldBy
  }

  init() {}
}
