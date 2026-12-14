import CoreLocation
import Foundation
import HealthKit

/// Reads what Health recorded during a run and summarises it with
/// `RunDetailsBuilder`. Only the route's altitudes are read from the GPS
/// route, and they leave the device only as height above the run's lowest
/// point.
extension HealthKitSource {
  private static let stepPrefix = "build.bent.fitness.runStep."
  private static let beatsPerMinute = HKUnit.count().unitDivided(by: .minute())

  func runDetails(_ id: UUID) async throws -> RunDetails? {
    let found = try await query(HealthTypes.workouts, HKQuery.predicateForObjects(with: [id]), limit: 1)
    guard let workout = found.first as? HKWorkout, workout.workoutActivityType == .running else { return nil }
    let events = workout.workoutEvents ?? []
    var recording = RunRecording(
      start: workout.startDate, end: workout.endDate, duration: workout.duration, pauses: Self.pauses(events, workout),
      segments: Self.segments(events))
    async let distance = optional { try await amounts(HealthTypes.distance, of: workout, unit: .meter()) }
    async let steps = optional { try await amounts(HealthTypes.stepCount, of: workout, unit: .count()) }
    async let heartRate = optional { try await readings(HealthTypes.heartRate, of: workout, unit: Self.beatsPerMinute) }
    async let altitude = optional { try await altitudes(of: workout) }
    async let effortScore = optional { try await effort(of: workout) }
    recording.distance = try await distance ?? []
    recording.steps = try await steps ?? []
    recording.heartRate = try await heartRate ?? []
    recording.altitude = try await altitude ?? []
    recording.totals = Self.totals(workout)
    recording.totals.effort = try await effortScore ?? nil
    return RunDetailsBuilder.build(recording)
  }

  /// Whether Health has asked for every type the app reads, the run detail
  /// types included. HealthKit raises an exception, which ends the app, for a
  /// workout route asked about without workouts, so the check names every
  /// type the app requests.
  func runDetailAccessAsked() async throws -> Bool {
    try await withCheckedThrowingContinuation { continuation in
      store.getRequestStatusForAuthorization(toShare: [], read: HealthTypes.Check.accessAsked.types) { status, error in
        if let error {
          continuation.resume(throwing: Self.mapped(error))
          return
        }
        continuation.resume(returning: status == .unnecessary)
      }
    }
  }

  /// Runs a read that details can do without. Only a locked database stops
  /// the sync, so the run waits for an unlock rather than going without.
  private func optional<T>(_ body: () async throws -> T) async throws -> T? {
    do {
      return try await body()
    } catch HealthAccessError.protectedDataUnavailable {
      throw HealthAccessError.protectedDataUnavailable
    } catch {
      return nil
    }
  }

  /// Samples the workout recorded, or, for a workout from an app that
  /// doesn't link its samples, the same app's samples during the workout.
  private func linked(_ type: HKQuantityType, of workout: HKWorkout) async throws -> [HKQuantitySample] {
    let associated = try await query(type, HKQuery.predicateForObjects(from: workout))
    if !associated.isEmpty { return associated.compactMap { $0 as? HKQuantitySample } }
    let during = NSCompoundPredicate(andPredicateWithSubpredicates: [
      HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: .strictStartDate),
      HKQuery.predicateForObjects(from: workout.sourceRevision.source),
    ])
    return try await query(type, during).compactMap { $0 as? HKQuantitySample }
  }

  private func amounts(_ type: HKQuantityType, of workout: HKWorkout, unit: HKUnit) async throws
    -> [RunRecording.Amount]
  {
    RunRecording.amounts(try await sampled(type, of: workout, unit: unit))
  }

  private func readings(_ type: HKQuantityType, of workout: HKWorkout, unit: HKUnit) async throws
    -> [RunRecording.Reading]
  {
    RunRecording.readings(try await sampled(type, of: workout, unit: unit))
  }

  /// The workout's samples of `type`, each condensed sample with its readings.
  private func sampled(_ type: HKQuantityType, of workout: HKWorkout, unit: HKUnit) async throws
    -> [RunRecording.Sampled]
  {
    var result: [RunRecording.Sampled] = []
    for sample in try await linked(type, of: workout) {
      let whole = RunRecording.Amount(
        start: sample.startDate, end: sample.endDate, value: sample.quantity.doubleValue(for: unit))
      let series = sample.count > 1 ? try await series(of: sample, unit: unit) : []
      result.append(RunRecording.Sampled(whole: whole, series: series))
    }
    return result
  }

  /// The readings HealthKit condensed into one sample, with their own intervals.
  private func series(of sample: HKQuantitySample, unit: HKUnit) async throws -> [RunRecording.Amount] {
    try await withCheckedThrowingContinuation { continuation in
      // HealthKit calls the handler on one queue, a reading at a time.
      let collected = SeriesAmounts()
      let query = HKQuantitySeriesSampleQuery(
        quantityType: sample.quantityType, predicate: HKQuery.predicateForObject(with: sample.uuid)
      ) { _, quantity, interval, _, done, error in
        guard !collected.finished else { return }
        if let error {
          collected.finished = true
          continuation.resume(throwing: Self.mapped(error))
          return
        }
        if let quantity, let interval {
          collected.amounts.append(
            RunRecording.Amount(start: interval.start, end: interval.end, value: quantity.doubleValue(for: unit)))
        }
        if done {
          collected.finished = true
          continuation.resume(returning: collected.amounts)
        }
      }
      store.execute(query)
    }
  }

  /// The route's altitudes, without its coordinates.
  private func altitudes(of workout: HKWorkout) async throws -> [RunRecording.Reading] {
    try await routeLocations(of: workout).filter { $0.verticalAccuracy >= 0 }.map {
      RunRecording.Reading(date: $0.timestamp, value: $0.altitude)
    }
  }

  /// Every location of the workout's routes, in order. The caller keeps only
  /// what it needs, and nothing here is sent, stored or logged.
  func routeLocations(of workout: HKWorkout) async throws -> [CLLocation] {
    let routes = try await query(HealthTypes.route, HKQuery.predicateForObjects(from: workout)).compactMap {
      $0 as? HKWorkoutRoute
    }
    var locations: [CLLocation] = []
    for route in routes {
      locations += try await withCheckedThrowingContinuation { continuation in
        // HealthKit calls the handler on one queue, a batch at a time.
        let collected = RouteLocations()
        let query = HKWorkoutRouteQuery(route: route) { _, batch, done, error in
          guard !collected.finished else { return }
          if let error {
            collected.finished = true
            continuation.resume(throwing: Self.mapped(error))
            return
          }
          collected.locations += batch ?? []
          if done {
            collected.finished = true
            continuation.resume(returning: collected.locations)
          }
        }
        store.execute(query)
      }
    }
    return locations
  }

  /// The effort score the runner gave the workout, from iOS 18.
  private func effort(of workout: HKWorkout) async throws -> Double? {
    guard #available(iOS 18.0, *) else { return nil }
    let samples = try await query(
      HKQuantityType(.workoutEffortScore),
      HKQuery.predicateForWorkoutEffortSamplesRelated(workout: workout, activity: nil))
    return (samples.last as? HKQuantitySample)?.quantity.doubleValue(for: .appleEffortScore())
  }

  static func pauses(_ events: [HKWorkoutEvent], _ workout: HKWorkout) -> [DateInterval] {
    var pauses: [DateInterval] = []
    var pausedAt: Date?
    for event in events.sorted(by: { $0.dateInterval.start < $1.dateInterval.start }) {
      switch event.type {
      case .pause, .motionPaused:
        if pausedAt == nil { pausedAt = event.dateInterval.start }
      case .resume, .motionResumed:
        if let start = pausedAt, event.dateInterval.start > start {
          pauses.append(DateInterval(start: start, end: event.dateInterval.start))
        }
        pausedAt = nil
      default:
        break
      }
    }
    if let start = pausedAt, workout.endDate > start { pauses.append(DateInterval(start: start, end: workout.endDate)) }
    return pauses
  }

  /// The planned steps the Watch saved as segments.
  static func segments(_ events: [HKWorkoutEvent]) -> [RunRecording.Segment] {
    events.compactMap { event in
      guard event.type == .segment, let metadata = event.metadata,
        let index = (metadata[stepPrefix + "index"] as? NSNumber)?.intValue,
        let name = metadata[stepPrefix + "name"] as? String,
        let metric = metadata[stepPrefix + "metric"] as? String,
        let target = (metadata[stepPrefix + "target"] as? NSNumber)?.intValue,
        let seconds = (metadata[stepPrefix + "activeSeconds"] as? NSNumber)?.doubleValue,
        let metres = (metadata[stepPrefix + "distanceMetres"] as? NSNumber)?.doubleValue,
        let ending = metadata[stepPrefix + "ending"] as? String
      else { return nil }
      return RunRecording.Segment(
        index: index, name: name, metric: metric, target: target,
        paceFast: (metadata[stepPrefix + "paceFastSecondsPerKm"] as? NSNumber)?.intValue,
        paceSlow: (metadata[stepPrefix + "paceSlowSecondsPerKm"] as? NSNumber)?.intValue,
        interval: event.dateInterval, activeSeconds: seconds, metres: metres, ending: ending)
    }
  }

  /// Whether this app or its Watch app, whose bundle ID extends this app's, saved the workout.
  static func ownWorkout(_ workout: HKWorkout) -> Bool {
    guard let own = Bundle.main.bundleIdentifier else { return false }
    let source = workout.sourceRevision.source.bundleIdentifier
    return source == own || source.hasPrefix(own + ".")
  }

  static func totals(_ workout: HKWorkout) -> RunRecording.Totals {
    var totals = RunRecording.Totals()
    // The same total the route view matches workouts on.
    totals.distanceMetres = workout.statistics(for: HealthTypes.distance)?.sumQuantity()?.doubleValue(for: .meter())
    let heart = workout.statistics(for: HealthTypes.heartRate)
    totals.heartRateAverage = heart?.averageQuantity()?.doubleValue(for: beatsPerMinute)
    totals.heartRateMaximum = heart?.maximumQuantity()?.doubleValue(for: beatsPerMinute)
    totals.energyKcal = workout.statistics(for: HealthTypes.activeEnergy)?.sumQuantity()?.doubleValue(for: .kilocalorie())
    totals.powerWatts = workout.statistics(for: HealthTypes.runningPower)?.averageQuantity()?.doubleValue(for: .watt())
    totals.strideMetres = workout.statistics(for: HealthTypes.strideLength)?.averageQuantity()?.doubleValue(for: .meter())
    totals.groundContactMs = workout.statistics(for: HealthTypes.groundContact)?.averageQuantity()?
      .doubleValue(for: .secondUnit(with: .milli))
    totals.verticalOscillationCm = workout.statistics(for: HealthTypes.verticalOscillation)?.averageQuantity()?
      .doubleValue(for: .meterUnit(with: .centi))
    let metadata = workout.metadata ?? [:]
    totals.ascentMetres = (metadata[HKMetadataKeyElevationAscended] as? HKQuantity)?.doubleValue(for: .meter())
    totals.descentMetres = (metadata[HKMetadataKeyElevationDescended] as? HKQuantity)?.doubleValue(for: .meter())
    totals.celsius = (metadata[HKMetadataKeyWeatherTemperature] as? HKQuantity)?.doubleValue(for: .degreeCelsius())
    if let humidity = (metadata[HKMetadataKeyWeatherHumidity] as? HKQuantity)?.doubleValue(for: .percent()) {
      // Apple Workout and the Fitness Watch app save 0 to 100. A value up to 1
      // from another app is a fraction, so it's scaled.
      totals.humidityPercent = ownWorkout(workout) || humidity > 1 ? humidity : humidity * 100
    }
    if let raw = (metadata[HKMetadataKeyWeatherCondition] as? NSNumber)?.intValue,
      let condition = HKWeatherCondition(rawValue: raw)
    {
      totals.condition = conditionNames[condition]
    }
    return totals
  }

  private static let conditionNames: [HKWeatherCondition: String] = [
    .clear: "Clear", .fair: "Fair", .partlyCloudy: "Partly cloudy", .mostlyCloudy: "Mostly cloudy",
    .cloudy: "Cloudy", .foggy: "Foggy", .haze: "Haze", .windy: "Windy", .blustery: "Blustery", .smoky: "Smoky",
    .dust: "Dust", .snow: "Snow", .hail: "Hail", .sleet: "Sleet", .freezingDrizzle: "Freezing drizzle",
    .freezingRain: "Freezing rain", .mixedRainAndHail: "Rain and hail", .mixedRainAndSnow: "Rain and snow",
    .mixedRainAndSleet: "Rain and sleet", .mixedSnowAndSleet: "Snow and sleet", .drizzle: "Drizzle",
    .scatteredShowers: "Scattered showers", .showers: "Showers", .thunderstorms: "Thunderstorms",
    .tropicalStorm: "Tropical storm", .hurricane: "Hurricane", .tornado: "Tornado",
  ]
}

/// Altitudes a route query has delivered so far.
private final class SeriesAmounts: @unchecked Sendable {
  var amounts: [RunRecording.Amount] = []
  var finished = false
}

private final class RouteLocations: @unchecked Sendable {
  var locations: [CLLocation] = []
  var finished = false
}
