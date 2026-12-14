import HealthKit

/// The Health types the app reads, and every set of types it asks Health
/// about. HealthKit raises an exception, which ends the app, when a request
/// or status check names a workout route without workouts. Each request,
/// status check and limited-history lookup uses a set from `Check`, and the
/// package tests check those sets on the real types.
enum HealthTypes {
  /// Match the overlap rule used by trainingRecords in the shared contract.
  static func sameStrengthSession(_ first: DateInterval, _ second: DateInterval) -> Bool {
    guard let overlap = first.intersection(with: second) else { return false }
    return overlap.duration >= 0.8 * max(first.duration, second.duration)
  }

  /// Manual runs have an account date but no measured start time. Match
  /// distance as on import, and require a similar duration too.
  struct RecordedRuns {
    private var byDay: [String: [(seconds: Double, km: Double)]] = [:]

    mutating func add(day: String, seconds: Double, km: Double) {
      byDay[day, default: []].append((seconds, km))
    }

    mutating func takeMatch(day: String, seconds: Double, km: Double) -> Bool {
      guard km > 0, let runs = byDay[day],
        let index = runs.indices.filter({ index in
          let run = runs[index]
          return abs(run.km - km) <= max(0.1, 0.05 * max(run.km, km))
            && abs(run.seconds - seconds) <= max(60, 0.05 * max(run.seconds, seconds))
        }).min(by: { abs(runs[$0].km - km) < abs(runs[$1].km - km) })
      else { return false }
      byDay[day]?.remove(at: index)
      return true
    }
  }

  static let bodyMass = HKQuantityType(.bodyMass)
  static let distance = HKQuantityType(.distanceWalkingRunning)
  static let workouts = HKObjectType.workoutType()
  static let heartRate = HKQuantityType(.heartRate)
  static let stepCount = HKQuantityType(.stepCount)
  static let activeEnergy = HKQuantityType(.activeEnergyBurned)
  static let runningPower = HKQuantityType(.runningPower)
  static let strideLength = HKQuantityType(.runningStrideLength)
  static let groundContact = HKQuantityType(.runningGroundContactTime)
  static let verticalOscillation = HKQuantityType(.runningVerticalOscillation)
  static let route = HKSeriesType.workoutRoute()

  /// The types run details read, besides workouts and distance.
  static var runDetailTypes: Set<HKObjectType> {
    var types: Set<HKObjectType> = [
      heartRate, stepCount, activeEnergy, runningPower, strideLength, groundContact, verticalOscillation, route,
    ]
    if #available(iOS 18.0, macOS 15.0, *) { types.insert(HKQuantityType(.workoutEffortScore)) }
    return types
  }

  static let nutrition: [String: HKQuantityType] = [
    "calories": HKQuantityType(.dietaryEnergyConsumed), "protein": HKQuantityType(.dietaryProtein),
    "carbs": HKQuantityType(.dietaryCarbohydrates), "fat": HKQuantityType(.dietaryFatTotal),
    "fibre": HKQuantityType(.dietaryFiber),
  ]
  /// Types read by the background device connection.
  static var readTypes: Set<HKObjectType> { Set([bodyMass, workouts, distance]).union(runDetailTypes) }

  /// The sets of types the app asks Health about.
  enum Check: CaseIterable {
    /// Asking for read access.
    case access
    case readWeight, readRun, readStrength, readFood, writeWeight, writeRun, writeStrength, writeFood

    var writes: Set<HKSampleType> {
      switch self {
      case .writeWeight: [HealthTypes.bodyMass]
      case .writeStrength: [HealthTypes.workouts]
      case .writeRun: [HealthTypes.workouts, HealthTypes.distance]
      case .writeFood: Set(HealthTypes.nutrition.values)
      default: []
      }
    }
    /// Whether Health has asked for every type the app reads.
    case accessAsked
    /// The limited-history start for weigh-ins and runs.
    case history
    /// The limited-history start for distance.
    case distanceHistory

    var types: Set<HKObjectType> {
      switch self {
      case .readWeight: [HealthTypes.bodyMass]
      case .readRun, .accessAsked: HealthTypes.readTypes.subtracting([HealthTypes.bodyMass])
      case .readStrength, .writeStrength: [HealthTypes.workouts]
      case .writeRun: [HealthTypes.workouts, HealthTypes.distance]
      case .readFood: Set(HealthTypes.nutrition.values)
      case .writeWeight, .writeFood: []
      case .access: HealthTypes.readTypes
      case .history: [HealthTypes.bodyMass, HealthTypes.workouts]
      case .distanceHistory: [HealthTypes.distance]
      }
    }
  }
}
