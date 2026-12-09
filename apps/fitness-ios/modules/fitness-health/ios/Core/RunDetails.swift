import Foundation

/// What Health recorded during a run, summarised for Fitness (records
/// contract 11, `runDetailsSchema`, with the workout's total distance from
/// contract 18). It never holds the GPS route: elevation
/// is metres above the run's lowest recorded point.
public struct RunDetails: Codable, Sendable, Equatable {
  public struct HeartRate: Codable, Sendable, Equatable {
    public var average: Int
    public var maximum: Int
  }

  public struct Weather: Codable, Sendable, Equatable {
    public var celsius: Double
    public var humidityPercent: Double?
    public var condition: String?
  }

  public struct Split: Codable, Sendable, Equatable {
    public var seconds: Double
    public var metres: Double
    public var heartRate: Int?
    public var ascentMetres: Double?
    public var descentMetres: Double?
  }

  public struct Pace: Codable, Sendable, Equatable {
    public var fast: Int
    public var slow: Int
  }

  public struct StepResult: Codable, Sendable, Equatable {
    public var index: Int
    public var name: String
    public var metric: String
    public var target: Int
    public var pace: Pace?
    public var seconds: Double
    public var metres: Double
    public var ending: String
    public var heartRate: Int?
  }

  public struct Point: Codable, Sendable, Equatable {
    public var t: Double
    /// Metres covered, left out when Health has no distance for the run.
    public var m: Double?
    public var hr: Int?
    public var el: Double?
    public var cad: Int?
  }

  public var movingSeconds: Double
  public var elapsedSeconds: Double
  /// The workout's total distance in metres, as Health keeps it, so the
  /// route view can tell apart workouts that started together. Fitness
  /// stores it from records contract 18.
  public var distanceMetres: Double?
  public var heartRate: HeartRate?
  public var cadence: Int?
  public var energyKcal: Double?
  public var ascentMetres: Double?
  public var descentMetres: Double?
  public var powerWatts: Double?
  public var strideMetres: Double?
  public var groundContactMs: Double?
  public var verticalOscillationCm: Double?
  public var weather: Weather?
  public var effort: Double?
  public var splits: [Split]
  public var steps: [StepResult]?
  public var series: [Point]
}

/// The raw Health data for one run, as the platform layer reads it.
public struct RunRecording: Sendable, Equatable {
  /// A quantity over an interval, such as metres or steps.
  public struct Amount: Sendable, Equatable {
    public var start: Date
    public var end: Date
    public var value: Double
    public init(start: Date, end: Date, value: Double) {
      self.start = start
      self.end = end
      self.value = value
    }
  }

  /// A reading at an instant, such as beats per minute or altitude, or one
  /// Health kept over an interval, which runs from `date` to `end`.
  public struct Reading: Sendable, Equatable {
    public var date: Date
    public var value: Double
    public var end: Date?
    public init(date: Date, value: Double, end: Date? = nil) {
      self.date = date
      self.value = value
      self.end = end
    }
  }

  /// A planned run step the Watch saved as a workout segment.
  public struct Segment: Sendable, Equatable {
    public var index: Int
    public var name: String
    public var metric: String
    public var target: Int
    public var paceFast: Int?
    public var paceSlow: Int?
    public var interval: DateInterval
    public var activeSeconds: Double
    public var metres: Double
    public var ending: String
    public init(
      index: Int, name: String, metric: String, target: Int, paceFast: Int? = nil, paceSlow: Int? = nil,
      interval: DateInterval, activeSeconds: Double, metres: Double, ending: String
    ) {
      self.index = index
      self.name = name
      self.metric = metric
      self.target = target
      self.paceFast = paceFast
      self.paceSlow = paceSlow
      self.interval = interval
      self.activeSeconds = activeSeconds
      self.metres = metres
      self.ending = ending
    }
  }

  /// Totals Health keeps for the workout.
  public struct Totals: Sendable, Equatable {
    /// The workout's total distance in metres.
    public var distanceMetres: Double?
    public var heartRateAverage: Double?
    public var heartRateMaximum: Double?
    public var energyKcal: Double?
    public var powerWatts: Double?
    public var strideMetres: Double?
    public var groundContactMs: Double?
    public var verticalOscillationCm: Double?
    public var ascentMetres: Double?
    public var descentMetres: Double?
    public var celsius: Double?
    public var humidityPercent: Double?
    public var condition: String?
    public var effort: Double?
    public init() {}
  }

  public var start: Date
  public var end: Date
  /// Seconds Health counts as the workout's duration, pauses excluded.
  public var duration: Double
  public var pauses: [DateInterval]
  public var distance: [Amount]
  public var steps: [Amount]
  public var heartRate: [Reading]
  public var altitude: [Reading]
  public var segments: [Segment]
  public var totals: Totals

  public init(
    start: Date, end: Date, duration: Double, pauses: [DateInterval] = [], distance: [Amount] = [],
    steps: [Amount] = [], heartRate: [Reading] = [], altitude: [Reading] = [], segments: [Segment] = [],
    totals: Totals = Totals()
  ) {
    self.start = start
    self.end = end
    self.duration = duration
    self.pauses = pauses
    self.distance = distance
    self.steps = steps
    self.heartRate = heartRate
    self.altitude = altitude
    self.segments = segments
    self.totals = totals
  }
}

/// Builds `RunDetails` from a recording, within the limits Fitness accepts.
public enum RunDetailsBuilder {
  public static let maximumSplits = 200
  public static let maximumPoints = 120
  public static let maximumSteps = 40
  /// A final part kilometre shorter than this is left out of the splits.
  static let shortestLastSplit = 50.0
  /// Altitude changes smaller than this are treated as GPS noise.
  static let climbThreshold = 2.0

  public static func build(_ recording: RunRecording) -> RunDetails? {
    let elapsed = recording.end.timeIntervalSince(recording.start)
    guard elapsed > 0, elapsed <= 86400 else { return nil }
    let clock = MovingClock(start: recording.start, end: recording.end, pauses: recording.pauses)
    let moving = min(elapsed, recording.duration > 0 ? recording.duration : clock.total)
    guard moving > 0 else { return nil }
    let track = DistanceTrack(recording.distance, clock: clock)
    let heart = Self.heart(recording.heartRate, clock: clock)
    let altitude = Self.altitude(recording.altitude, clock: clock)
    let steps = recording.steps.map {
      StepCount(t: clock.seconds(at: $0.end), span: clock.seconds(at: $0.end) - clock.seconds(at: $0.start), value: $0.value)
    }

    let splits = Self.splits(track: track, heart: heart, altitude: altitude)
    let series = Self.series(moving: moving, track: track, heart: heart, altitude: altitude, steps: steps)
    let totalSteps = recording.steps.reduce(0) { $0 + $1.value }
    let cadence = totalSteps > 0 ? Int((totalSteps / (moving / 60)).rounded()) : nil
    let totals = recording.totals
    let average = (totals.heartRateAverage ?? heartRate(heart, from: 0, to: .greatestFiniteMagnitude)).flatMap(bpm)
    let maximum = (totals.heartRateMaximum ?? heart.map(\.value).max()).flatMap(bpm)
    let climb = Self.climb(altitude.map(\.value))

    return RunDetails(
      movingSeconds: round(moving, 1),
      elapsedSeconds: round(max(elapsed, moving), 1),
      distanceMetres: bounded(totals.distanceMetres, 0...500_000, places: 1),
      heartRate: average.flatMap { average in
        maximum.map { RunDetails.HeartRate(average: min(average, $0), maximum: $0) }
      },
      cadence: cadence.flatMap { (0...300).contains($0) ? $0 : nil },
      energyKcal: bounded(totals.energyKcal, 0...20000, places: 0),
      ascentMetres: bounded(totals.ascentMetres ?? (altitude.isEmpty ? nil : climb.ascent), 0...20000, places: 1),
      descentMetres: bounded(totals.descentMetres ?? (altitude.isEmpty ? nil : climb.descent), 0...20000, places: 1),
      powerWatts: bounded(totals.powerWatts, 0...2000, places: 0),
      strideMetres: bounded(totals.strideMetres, 0...5, places: 2),
      groundContactMs: bounded(totals.groundContactMs, 0...2000, places: 0),
      verticalOscillationCm: bounded(totals.verticalOscillationCm, 0...50, places: 1),
      weather: totals.celsius.flatMap { celsius in
        (-60...60).contains(celsius)
          ? RunDetails.Weather(
            celsius: round(celsius, 1),
            humidityPercent: bounded(totals.humidityPercent, 0...100, places: 0),
            condition: totals.condition.flatMap(label))
          : nil
      },
      effort: bounded(totals.effort, 1...10, places: 1),
      splits: splits,
      steps: Self.stepResults(recording.segments, heart: heart, clock: clock),
      series: series)
  }

  // MARK: Splits

  static func splits(
    track: DistanceTrack, heart: [HeartReading], altitude: [(t: Double, value: Double)]
  ) -> [RunDetails.Split] {
    let total = track.total
    var result: [RunDetails.Split] = []
    var from = (t: 0.0, m: 0.0)
    var kilometre = 1
    while result.count < maximumSplits {
      let goal = Double(kilometre) * 1000
      let to: (t: Double, m: Double)
      if goal <= total, let t = track.seconds(atMetres: goal) {
        to = (t, goal)
      } else {
        let rest = total - from.m
        guard rest >= shortestLastSplit, let last = track.points.last else { break }
        to = (last.t, total)
      }
      let seconds = to.t - from.t
      if seconds > 0 {
        let climb = Self.climb(altitude.filter { $0.t >= from.t && $0.t <= to.t }.map(\.value))
        let hasAltitude = altitude.contains { $0.t >= from.t && $0.t <= to.t }
        result.append(
          RunDetails.Split(
            seconds: round(seconds, 1), metres: round(to.m - from.m, 1),
            heartRate: heartRate(heart, from: from.t, to: to.t).flatMap(bpm),
            ascentMetres: hasAltitude ? round(min(climb.ascent, 2000), 1) : nil,
            descentMetres: hasAltitude ? round(min(climb.descent, 2000), 1) : nil))
      }
      if to.m >= total { break }
      from = to
      kilometre += 1
    }
    return result
  }

  // MARK: Series

  static func series(
    moving: Double, track: DistanceTrack, heart: [HeartReading],
    altitude: [(t: Double, value: Double)], steps: [StepCount]
  ) -> [RunDetails.Point] {
    let count = max(2, min(maximumPoints, Int(moving / 5) + 1))
    let step = moving / Double(count - 1)
    let window = max(step, 20)
    var points: [RunDetails.Point] = []
    var lastMetres = 0.0
    for index in 0..<count {
      let t = index == count - 1 ? moving : Double(index) * step
      let metres = max(lastMetres, min(track.metres(atSeconds: t), 500_000))
      lastMetres = metres
      let hr = heartRate(heart, from: t - window / 2, to: t + window / 2, closed: true).flatMap(bpm)
      let el = interpolate(altitude, at: t).flatMap { (0...9000).contains($0) ? round($0, 1) : nil }
      let stepWindow = steps.filter { abs($0.t - t) <= window / 2 }
      let stepSeconds = stepWindow.reduce(0) { $0 + max($1.span, 0) }
      let cad =
        stepSeconds >= 5
        ? Int((stepWindow.reduce(0) { $0 + $1.value } / (stepSeconds / 60)).rounded()) : nil
      points.append(
        RunDetails.Point(
          t: round(t, 1), m: track.total > 0 ? round(metres, 1) : nil, hr: hr, el: el,
          cad: cad.flatMap { (0...300).contains($0) ? $0 : nil }))
    }
    return points
  }

  // MARK: Steps

  static func stepResults(
    _ segments: [RunRecording.Segment], heart: [HeartReading], clock: MovingClock
  ) -> [RunDetails.StepResult]? {
    let endings: Set<String> = ["targetReached", "runnerAdvanced", "runEnded"]
    let results = segments
      .filter {
        (0..<maximumSteps).contains($0.index) && ["time", "distance"].contains($0.metric)
          && (1...50000).contains($0.target) && endings.contains($0.ending)
      }
      .sorted { $0.index < $1.index }
      .prefix(maximumSteps)
      .compactMap { segment -> RunDetails.StepResult? in
        guard let name = label(segment.name, maximum: 80) else { return nil }
        let pace: RunDetails.Pace? =
          if let fast = segment.paceFast, let slow = segment.paceSlow, (60...1800).contains(fast),
            (60...1800).contains(slow), fast <= slow
          {
            RunDetails.Pace(fast: fast, slow: slow)
          } else { nil }
        let from = clock.seconds(at: segment.interval.start)
        let to = clock.seconds(at: segment.interval.end)
        return RunDetails.StepResult(
          index: segment.index, name: name, metric: segment.metric, target: segment.target, pace: pace,
          seconds: round(min(max(segment.activeSeconds, 0), 86400), 1),
          metres: round(min(max(segment.metres, 0), 500_000), 1), ending: segment.ending,
          heartRate: heartRate(heart, from: from, to: to).flatMap(bpm))
      }
    return results.isEmpty ? nil : Array(results)
  }

  // MARK: Heart rate

  /// Seconds a heart rate reading at an instant stands for, about the gap
  /// between the Apple Watch's readings during a workout.
  static let instantSeconds = 5.0

  /// Heart rate readings in moving seconds. Readings taken while paused are
  /// left out, and a reading Health kept over an interval keeps only its
  /// moving part.
  static func heart(_ readings: [RunRecording.Reading], clock: MovingClock) -> [HeartReading] {
    readings.compactMap { reading in
      guard (25...250).contains(reading.value) else { return nil }
      let t = clock.seconds(at: reading.date)
      guard let end = reading.end, end > reading.date else {
        return clock.isPaused(reading.date) ? nil : HeartReading(t: t, end: nil, value: reading.value)
      }
      let moving = clock.seconds(at: end)
      return moving > t ? HeartReading(t: t, end: moving, value: reading.value) : nil
    }
  }

  /// The average heart rate from `from` up to `to` moving seconds, or
  /// through `to` when `closed`. A reading kept over an interval counts for
  /// the moving seconds it overlaps, and a reading at an instant inside the
  /// window counts for `instantSeconds`.
  static func heartRate(_ heart: [HeartReading], from: Double, to: Double, closed: Bool = false) -> Double? {
    guard to > from else { return nil }
    var seconds = 0.0
    var beats = 0.0
    for reading in heart {
      let weight: Double
      if let end = reading.end {
        weight = max(0, min(end, to) - max(reading.t, from))
      } else {
        let inside = reading.t >= from && (closed ? reading.t <= to : reading.t < to)
        weight = inside ? instantSeconds : 0
      }
      seconds += weight
      beats += weight * reading.value
    }
    return seconds > 0 ? beats / seconds : nil
  }

  // MARK: Altitude

  /// Altitudes in moving seconds, as metres above the lowest one, smoothed
  /// over a few readings to take out GPS noise.
  static func altitude(_ readings: [RunRecording.Reading], clock: MovingClock) -> [(t: Double, value: Double)] {
    let sorted = readings.sorted { $0.date < $1.date }
    guard let lowest = sorted.map(\.value).min() else { return [] }
    let raw = sorted.map { (t: clock.seconds(at: $0.date), value: $0.value - lowest) }
    let radius = 2
    return raw.indices.map { index in
      let window = raw[max(0, index - radius)...min(raw.count - 1, index + radius)]
      return (raw[index].t, window.reduce(0) { $0 + $1.value } / Double(window.count))
    }
  }

  /// Metres climbed and descended, ignoring changes below `climbThreshold`.
  static func climb(_ values: [Double]) -> (ascent: Double, descent: Double) {
    guard var reference = values.first else { return (0, 0) }
    var ascent = 0.0
    var descent = 0.0
    for value in values.dropFirst() {
      let change = value - reference
      if change >= climbThreshold {
        ascent += change
        reference = value
      } else if change <= -climbThreshold {
        descent -= change
        reference = value
      }
    }
    return (ascent, descent)
  }

  // MARK: Helpers

  static func interpolate(_ points: [(t: Double, value: Double)], at t: Double) -> Double? {
    guard let first = points.first, let last = points.last else { return nil }
    if t <= first.t { return t >= first.t - 30 ? first.value : nil }
    if t >= last.t { return t <= last.t + 30 ? last.value : nil }
    guard let upper = points.firstIndex(where: { $0.t >= t }), upper > 0 else { return nil }
    let a = points[upper - 1]
    let b = points[upper]
    guard b.t - a.t <= 120 else { return nil }
    if b.t == a.t { return b.value }
    return a.value + (b.value - a.value) * (t - a.t) / (b.t - a.t)
  }

  static func bpm(_ value: Double) -> Int? {
    let rounded = Int(value.rounded())
    return (25...250).contains(rounded) ? rounded : nil
  }

  static func bounded(_ value: Double?, _ range: ClosedRange<Double>, places: Int) -> Double? {
    guard let value, value.isFinite, range.contains(value) else { return nil }
    return round(value, places)
  }

  static func round(_ value: Double, _ places: Int) -> Double {
    let scale = pow(10, Double(places))
    return (value * scale).rounded() / scale
  }

  static func label(_ text: String) -> String? { label(text, maximum: 40) }

  static func label(_ text: String, maximum: Int) -> String? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\0", with: "")
    guard !trimmed.isEmpty else { return nil }
    return String(trimmed.prefix(maximum))
  }
}

/// A heart rate at `t` moving seconds, or kept from `t` to `end`.
struct HeartReading {
  let t: Double
  let end: Double?
  let value: Double
}

/// Steps counted over `span` moving seconds, ending `t` seconds in.
struct StepCount {
  let t: Double
  let span: Double
  let value: Double
}

/// Converts dates in a run to seconds of moving time, pauses excluded.
struct MovingClock {
  let start: Date
  let pauses: [DateInterval]
  let total: Double

  init(start: Date, end: Date, pauses: [DateInterval]) {
    self.start = start
    let clipped = pauses
      .compactMap { $0.intersection(with: DateInterval(start: start, end: max(start, end))) }
      .sorted { $0.start < $1.start }
    var merged: [DateInterval] = []
    for pause in clipped {
      if let last = merged.last, pause.start <= last.end {
        merged[merged.count - 1] = DateInterval(start: last.start, end: max(last.end, pause.end))
      } else {
        merged.append(pause)
      }
    }
    self.pauses = merged
    total = end.timeIntervalSince(start) - merged.reduce(0) { $0 + $1.duration }
  }

  /// Whether the run was paused at this date.
  func isPaused(_ date: Date) -> Bool {
    pauses.contains { $0.start <= date && date < $0.end }
  }

  func seconds(at date: Date) -> Double {
    var seconds = date.timeIntervalSince(start)
    for pause in pauses where pause.start < date {
      seconds -= min(date, pause.end).timeIntervalSince(pause.start)
    }
    return max(0, seconds)
  }
}

/// Cumulative distance over moving time, from Health's distance samples.
struct DistanceTrack {
  /// Moving seconds and metres covered, in order, starting at zero.
  let points: [(t: Double, m: Double)]
  var total: Double { points.last?.m ?? 0 }

  init(_ amounts: [RunRecording.Amount], clock: MovingClock) {
    var points: [(t: Double, m: Double)] = [(0, 0)]
    var metres = 0.0
    for amount in amounts.sorted(by: { $0.start < $1.start }) where amount.value > 0 && amount.value.isFinite {
      let start = clock.seconds(at: amount.start)
      let end = max(start, clock.seconds(at: amount.end))
      if let last = points.last, start > last.t { points.append((start, metres)) }
      metres += amount.value
      let t = max(end, points.last?.t ?? 0)
      points.append((t, metres))
    }
    self.points = points
  }

  func metres(atSeconds t: Double) -> Double {
    guard let last = points.last else { return 0 }
    if t >= last.t { return last.m }
    guard let upper = points.firstIndex(where: { $0.t >= t }), upper > 0 else { return 0 }
    let a = points[upper - 1]
    let b = points[upper]
    if b.t == a.t { return b.m }
    return a.m + (b.m - a.m) * (t - a.t) / (b.t - a.t)
  }

  func seconds(atMetres m: Double) -> Double? {
    guard let upper = points.firstIndex(where: { $0.m >= m }) else { return nil }
    guard upper > 0 else { return points[upper].t }
    let a = points[upper - 1]
    let b = points[upper]
    if b.m == a.m { return b.t }
    return a.t + (b.t - a.t) * (m - a.m) / (b.m - a.m)
  }
}

extension RunRecording {
  /// A Health quantity sample as read: its interval and value and, for a
  /// sample HealthKit condensed from several readings, as on older Apple
  /// Watch workouts, each of those readings.
  public struct Sampled: Sendable, Equatable {
    public var whole: Amount
    public var series: [Amount]
    public init(whole: Amount, series: [Amount] = []) {
      self.whole = whole
      self.series = series
    }
  }

  /// The amounts of these samples, each condensed sample as its own
  /// readings, so splits keep the pace of every interval.
  public static func amounts(_ samples: [Sampled]) -> [Amount] {
    samples.flatMap { $0.series.isEmpty ? [$0.whole] : $0.series }
  }

  /// The readings of these samples. Health keeps consecutive equal
  /// readings of a condensed sample as one reading over an interval, so
  /// such a reading keeps its interval, and splits, planned steps and the
  /// series weigh it by the moving time it covers.
  public static func readings(_ samples: [Sampled]) -> [Reading] {
    amounts(samples).map { amount in
      Reading(date: amount.start, value: amount.value, end: amount.end > amount.start ? amount.end : nil)
    }
  }
}
