import CryptoKit
import Foundation
import HealthKit

private let exportKey = "build.bent.fitness.export"
private let watchKey = "build.bent.fitness.workoutId"

extension HealthKitSource {
  static func isExport(_ sample: HKSample) -> Bool { sample.metadata?[exportKey] != nil }
}

/// Keep raw Health UUIDs and account identifiers out of the other store.
private func opaqueID(_ text: String) -> String {
  var bytes = Array(SHA256.hash(data: Data(text.utf8)).prefix(16))
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  return bytes.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)).uuidString.lowercased() }
}

private struct SamplePage {
  let samples: [HKSample]
  let deleted: [HKDeletedObject]
  let next: HKQueryAnchor
}

private struct ExchangeRequest: Decodable {
  let owner: String
  let enrollmentId: String
  let timezone: String
  let cutoff: Double
  let directions: Set<HealthDirection>
  let key: String?
  let anchor: String?
  let entries: [ExportEntry]?
}

private struct ExportEntry: Decodable {
  let id: String
  let revision: Int
  let date: String
  let name: String?
  let values: [String: Double]?
  let start: Double?
  let seconds: Double?
  let km: Double?
  let direction: HealthDirection
}

private struct ExchangeContext {
  let session: SyncSession
  let days: AccountDays
  let state: SyncState
  let scope: String
}

extension SyncService {
  private func context(_ request: ExchangeRequest) async throws -> ExchangeContext {
    guard let session = try await lifecycle.currentSession(),
      let active = try await lifecycle.document().active, active.userId == request.owner,
      active.enrollmentId == request.enrollmentId, let state = try await lifecycle.storage()?.load(),
      !state.awaitingHealthStep, state.selected == request.directions,
      abs(state.cutoff.timeIntervalSince1970 * 1000 - request.cutoff) < 1,
      let days = AccountDays(timezone: request.timezone), await lifecycle.isCurrent(session)
    else { throw LifecycleError.enrollmentChanged }
    return ExchangeContext(
      session: session, days: days, state: state, scope: opaqueID(origin.absoluteString + "/" + request.owner))
  }

  /// Some apps attach the food name to the parent correlation only.
  /// Keep the quantity UUIDs for updates and deletions, and use the parent
  /// to distinguish different foods recorded at the same time.
  private func foods(for samples: [HKSample]) async throws -> [UUID: HKCorrelation] {
    let quantities = samples.compactMap { $0 as? HKQuantitySample }.filter { !HealthKitSource.isExport($0) }
    guard let first = quantities.first else { return [:] }
    let ids = Set(quantities.map(\.uuid))
    let matching = HKQuery.predicateForObjects(with: ids)
    let matches: [HKCorrelation] = try await withCheckedThrowingContinuation { continuation in
      let query = HKCorrelationQuery(
        type: HKCorrelationType(.food), predicate: nil, samplePredicates: [first.quantityType: matching]
      ) { _, results, error in
        if let error {
          continuation.resume(throwing: error)
        } else {
          continuation.resume(returning: results ?? [])
        }
      }
      health.execute(query)
    }
    var parents = [UUID: HKCorrelation]()
    for food in matches {
      for child in food.objects where ids.contains(child.uuid) { parents[child.uuid] = food }
    }
    return parents
  }

  /// Read one page. The caller checkpoints the anchor only after Fitness accepts the page.
  func healthChanges(_ input: String) async throws -> String {
    let request = try JSONDecoder().decode(ExchangeRequest.self, from: Data(input.utf8))
    let context = try await context(request)
    let key = request.key ?? ""
    let type: HKSampleType
    var predicates = [HKQuery.predicateForSamples(withStart: context.state.cutoff, end: nil, options: .strictStartDate)]
    if key == "strength", request.directions.contains(.readStrength) {
      type = HealthTypes.workouts
      predicates.append(
        NSCompoundPredicate(orPredicateWithSubpredicates: [
          HKQuery.predicateForWorkouts(with: .traditionalStrengthTraining),
          HKQuery.predicateForWorkouts(with: .functionalStrengthTraining),
        ]))
    } else if let nutrient = HealthTypes.nutrition[key], request.directions.contains(.readFood) {
      type = nutrient
    } else {
      throw LifecycleError.enrollmentChanged
    }
    let anchor = try request.anchor.flatMap { encoded -> HKQueryAnchor? in
      guard let data = Data(base64Encoded: encoded) else { return nil }
      return try NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
    }
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: predicates)
    let limit = 100
    let page: SamplePage = try await withCheckedThrowingContinuation { continuation in
      let query = HKAnchoredObjectQuery(
        type: type, predicate: predicate, anchor: anchor, limit: limit
      ) { _, samples, deleted, next, error in
        if let next, error == nil {
          continuation.resume(returning: SamplePage(samples: samples ?? [], deleted: deleted ?? [], next: next))
        } else {
          continuation.resume(throwing: error ?? HealthAccessError.protectedDataUnavailable)
        }
      }
      health.execute(query)
    }
    let cursor = try NSKeyedArchiver.archivedData(withRootObject: page.next, requiringSecureCoding: true).base64EncodedString()
    let identify: (UUID) -> String = { opaqueID(context.scope + "/" + $0.uuidString) }
    let parents = try await foods(for: page.samples)
    var added = [[String: Any]]()
    for sample in page.samples where !HealthKitSource.isExport(sample) && sample.metadata?[watchKey] == nil {
      var item: [String: Any] = ["id": identify(sample.uuid), "start": sample.startDate.timeIntervalSince1970 * 1000]
      if let quantity = sample as? HKQuantitySample {
        let parent = parents[sample.uuid]
        let label = parent?.metadata?[HKMetadataKeyFoodType] as? String ?? sample.metadata?[HKMetadataKeyFoodType] as? String
        let name = label?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !name.isEmpty { item["name"] = String(name.prefix(80)) }
        if let parent {
          item["group"] = identify(parent.uuid)
        } else {
          item["group"] = opaqueID(
            context.scope + "/" + sample.sourceRevision.source.bundleIdentifier + "/"
              + String(sample.startDate.timeIntervalSince1970) + "/" + name)
        }
        item["amount"] = quantity.quantity.doubleValue(for: key == "calories" ? .kilocalorie() : .gram())
      } else if let workout = sample as? HKWorkout {
        item["end"] = workout.endDate.timeIntervalSince1970 * 1000
        item["duration"] = workout.duration
      }
      added.append(item)
    }
    guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
    let result: [String: Any] = [
      "added": added, "removed": page.deleted.map { identify($0.uuid) }, "anchor": cursor,
      "more": page.samples.count + page.deleted.count >= limit,
    ]
    guard let json = String(data: try JSONSerialization.data(withJSONObject: result), encoding: .utf8)
    else { throw CocoaError(.fileWriteInapplicableStringEncoding) }
    return json
  }

  /// Reconcile only this account's tagged samples. Never remove another app's
  /// samples, Watch recordings, or entries outside the selected history.
  func saveToHealth(_ input: String) async throws -> [String] {
    let request = try JSONDecoder().decode(ExchangeRequest.self, from: Data(input.utf8))
    let context = try await context(request)
    guard let requested = request.entries else { throw LifecycleError.enrollmentChanged }
    let source = HealthKitSource(store: health)
    var unavailable = Set<String>()
    let now = Date()
    let cutoff = context.state.cutoff
    // Only in-range replacements can retain an existing Health copy. Moving
    // a meal or run to before the cutoff removes the old in-range sample.
    let entries = requested.filter { entry in
      guard let start = entry.time(in: context.days, now: now) else { return false }
      return start >= cutoff
    }
    let dates = HKQuery.predicateForSamples(withStart: cutoff, end: nil, options: .strictStartDate)
    let own = HKQuery.predicateForObjects(withMetadataKey: exportKey, allowedValues: [context.scope])
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [dates, own])
    var quantities = [(String, HKQuantityType, HealthDirection)]()
    if request.directions.contains(.writeFood) {
      quantities += HealthTypes.nutrition.map { ($0.key, $0.value, .writeFood) }
    }
    if request.directions.contains(.writeWeight) { quantities.append(("kg", HealthTypes.bodyMass, .writeWeight)) }
    for (key, type, direction) in quantities {
      let relevant = entries.filter { $0.direction == direction && $0.values?[key] != nil }
      guard health.authorizationStatus(for: type) == .sharingAuthorized else {
        if !relevant.isEmpty { unavailable.insert(key) }
        continue
      }
      let old = try await source.query(type, predicate)
      var existing = samplesByID(old)
      var save = [HKQuantitySample]()
      for entry in relevant {
        let id = syncID(context, entry, key)
        let last = existing.removeValue(forKey: id)
        guard let value = entry.values?[key], let time = entry.time(in: context.days, now: now),
          version(last) < entry.revision
        else { continue }
        let unit: HKUnit = key == "calories" ? .kilocalorie() : key == "kg" ? .gramUnit(with: .kilo) : .gram()
        var metadata = exportMetadata(context, id, entry.revision)
        if let name = entry.name { metadata[HKMetadataKeyFoodType] = name }
        save.append(
          HKQuantitySample(
            type: type, quantity: HKQuantity(unit: unit, doubleValue: value), start: time, end: time, metadata: metadata))
      }
      guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
      if !save.isEmpty { try await health.save(save) }
      guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
      if !existing.isEmpty { try await health.delete(Array(existing.values)) }
    }
    let warnings = try await saveWorkouts(entries, context: context, dates: dates)
    return unavailable.union(warnings).sorted()
  }

  private func unmatchedRuns(
    _ entries: [ExportEntry], workouts: [HKWorkout], days: AccountDays, source: HealthKitSource
  ) async -> [ExportEntry] {
    let dates = Set(entries.filter { $0.direction == .writeRun }.map(\.date))
    guard !dates.isEmpty else { return entries }
    var recorded = HealthTypes.RecordedRuns()
    // A walk the owner changed to a run in Fitness is still a walk in Health.
    for workout in workouts where workout.isRunOrWalk && !HealthKitSource.isExport(workout) {
      let date = days.day(workout.startDate)
      guard dates.contains(date), case let .km(km) = await source.distance(of: workout) else { continue }
      recorded.add(day: date, seconds: workout.duration, km: km)
    }
    return entries.filter { entry in
      guard entry.direction == .writeRun, let seconds = entry.seconds, let km = entry.km else { return true }
      return !recorded.takeMatch(day: entry.date, seconds: seconds, km: km)
    }
  }

  private func saveWorkouts(_ requested: [ExportEntry], context: ExchangeContext, dates: NSPredicate) async throws -> [String] {
    let source = HealthKitSource(store: health)
    let now = Date()
    let cutoff = context.state.cutoff
    var unavailable = Set<String>()
    if !context.state.selected.isDisjoint(with: [.writeRun, .writeStrength]) {
      guard health.authorizationStatus(for: HealthTypes.workouts) == .sharingAuthorized else {
        return Array(unavailable) + ["workouts"]
      }
      let workouts = try await source.query(HealthTypes.workouts, dates).compactMap { $0 as? HKWorkout }
      let entries = await unmatchedRuns(requested, workouts: workouts, days: context.days, source: source)
      let strength = workouts.filter {
        !HealthKitSource.isExport($0)
          && ($0.workoutActivityType == .traditionalStrengthTraining || $0.workoutActivityType == .functionalStrengthTraining)
      }.map { DateInterval(start: $0.startDate, end: $0.endDate) }
      let recorded = Set(workouts.compactMap { ($0.metadata?[watchKey] as? String)?.lowercased() })
      for direction in [HealthDirection.writeRun, .writeStrength] where context.state.selected.contains(direction) {
        let run = direction == .writeRun
        let activity: HKWorkoutActivityType = run ? .running : .traditionalStrengthTraining
        var existing = samplesByID(
          workouts.filter { $0.metadata?[exportKey] as? String == context.scope && $0.workoutActivityType == activity })
        for entry in entries where entry.direction == direction {
          guard !recorded.contains(entry.id.lowercased()) else { continue }
          if !run, let seconds = entry.seconds, seconds > 0, let start = entry.time(in: context.days, now: now) {
            let session = DateInterval(start: start, duration: seconds)
            if strength.contains(where: { HealthTypes.sameStrengthSession(session, $0) }) { continue }
          }
          let id = syncID(context, entry, "workout")
          let last = existing.removeValue(forKey: id)
          guard let seconds = entry.seconds, seconds > 0, let start = entry.time(in: context.days, now: now),
            start >= cutoff, start.addingTimeInterval(seconds) <= now, version(last) < entry.revision
          else { continue }
          if run && health.authorizationStatus(for: HealthTypes.distance) != .sharingAuthorized {
            unavailable.insert("running distance")
            continue
          }
          guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
          try await saveSession(entry, start: start, seconds: seconds, context: context, id: id)
        }
        guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
        if !existing.isEmpty { try await health.delete(Array(existing.values)) }
        if run && health.authorizationStatus(for: HealthTypes.distance) == .sharingAuthorized {
          let own = HKQuery.predicateForObjects(withMetadataKey: exportKey, allowedValues: [context.scope])
          let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [dates, own])
          let distances = samplesByID(try await source.query(HealthTypes.distance, predicate))
          let keep = Set(entries.filter { $0.direction == .writeRun && ($0.km ?? 0) > 0 }.map { syncID(context, $0, "km") })
          let obsolete = distances.filter { !keep.contains($0.key) }.values
          guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
          if !obsolete.isEmpty { try await health.delete(Array(obsolete)) }
        }
      }
    }
    return unavailable.sorted()
  }

  private func saveSession(
    _ entry: ExportEntry, start: Date, seconds: Double, context: ExchangeContext, id: String
  ) async throws {
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = entry.direction == .writeRun ? .running : .traditionalStrengthTraining
    let builder = HKWorkoutBuilder(healthStore: health, configuration: configuration, device: nil)
    let end = start.addingTimeInterval(seconds)
    do {
      try await builder.beginCollection(at: start)
      try await builder.addMetadata(exportMetadata(context, id, entry.revision))
      if let km = entry.km, km > 0 {
        let distance = HKQuantitySample(
          type: HealthTypes.distance, quantity: HKQuantity(unit: .meterUnit(with: .kilo), doubleValue: km),
          start: start, end: end, metadata: exportMetadata(context, syncID(context, entry, "km"), entry.revision))
        try await builder.addSamples([distance])
      }
      try await builder.endCollection(at: end)
      guard await lifecycle.isCurrent(context.session) else { throw LifecycleError.enrollmentChanged }
      _ = try await builder.finishWorkout()
    } catch {
      builder.discardWorkout()
      throw error
    }
  }
}

private func samplesByID(_ samples: [HKSample]) -> [String: HKSample] {
  var result = [String: HKSample]()
  for sample in samples {
    if let id = sample.metadata?[HKMetadataKeySyncIdentifier] as? String { result[id] = sample }
  }
  return result
}
private func version(_ sample: HKSample?) -> Int { sample?.metadata?[HKMetadataKeySyncVersion] as? Int ?? 0 }
private func syncID(_ context: ExchangeContext, _ entry: ExportEntry, _ key: String) -> String {
  opaqueID(context.scope + "/" + entry.id.lowercased() + "/" + key)
}
private func exportMetadata(_ context: ExchangeContext, _ id: String, _ revision: Int) -> [String: Any] {
  [
    exportKey: context.scope, HKMetadataKeySyncIdentifier: id, HKMetadataKeySyncVersion: revision,
    HKMetadataKeyWasUserEntered: true,
  ]
}

extension ExportEntry {
  /// Meals and manual results have an account day. Use the log time on that
  /// day, falling back to midday for earlier days with no time recorded.
  fileprivate func time(in days: AccountDays, now: Date) -> Date? {
    guard let midnight = days.start(of: date), midnight <= now else { return nil }
    if let start {
      let instant = Date(timeIntervalSince1970: start / 1000)
      if days.day(instant) == date { return instant }
    }
    return min(midnight.addingTimeInterval(43200), now.addingTimeInterval(-(seconds ?? 0)))
  }
}
