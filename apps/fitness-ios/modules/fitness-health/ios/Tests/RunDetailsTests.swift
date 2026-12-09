import XCTest
@testable import FitnessHealthCore

private let noon = date("2026-11-20T02:00:00Z")
private let cutoff = date("2026-11-10T00:00:00+10:00")
private let start = date("2026-11-18T06:00:00+10:00")

private func at(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

/// A steady run: `metres` every 10 seconds for `seconds`, heart rate
/// rising by a beat a minute from 130, and cadence of 170.
private func recording(
  seconds: Double = 1500, metresPerTenSeconds: Double = 36, pauses: [DateInterval] = []
) -> RunRecording {
  let paused = pauses.reduce(0) { $0 + $1.duration }
  let end = at(seconds + paused)
  var distance: [RunRecording.Amount] = []
  var steps: [RunRecording.Amount] = []
  var heart: [RunRecording.Reading] = []
  var t = 0.0
  while t < seconds + paused {
    let from = at(t)
    let to = at(t + 10)
    t += 10
    if pauses.contains(where: { from >= $0.start && from < $0.end }) { continue }
    distance.append(.init(start: from, end: to, value: metresPerTenSeconds))
    steps.append(.init(start: from, end: to, value: 170.0 / 6))
    heart.append(.init(date: from, value: 130 + (t / 60).rounded(.down)))
  }
  return RunRecording(
    start: start, end: end, duration: seconds, pauses: pauses, distance: distance, steps: steps, heartRate: heart)
}

final class RunDetailsBuilderTests: XCTestCase {
  func testSplitsAreEachKilometreAndTheLastPartKilometre() throws {
    // 3.6 m/s for 25 minutes: 5.4 km, 277.8 seconds a kilometre.
    let details = try XCTUnwrap(RunDetailsBuilder.build(recording()))
    XCTAssertEqual(details.splits.count, 6)
    XCTAssertEqual(details.splits[0].metres, 1000)
    XCTAssertEqual(details.splits[0].seconds, 277.8, accuracy: 0.2)
    XCTAssertEqual(details.splits[5].metres, 400, accuracy: 0.5)
    XCTAssertEqual(details.splits.map(\.seconds).reduce(0, +), 1500, accuracy: 1)
    // Heart rate rises over the run, so later splits average higher.
    let first = try XCTUnwrap(details.splits[0].heartRate)
    let fifth = try XCTUnwrap(details.splits[4].heartRate)
    XCTAssertLessThan(first, fifth)
  }

  func testPausesDontCountTowardsSplitTimesOrMovingTime() throws {
    let pause = DateInterval(start: at(600), duration: 300)
    let details = try XCTUnwrap(RunDetailsBuilder.build(recording(pauses: [pause])))
    XCTAssertEqual(details.movingSeconds, 1500)
    XCTAssertEqual(details.elapsedSeconds, 1800)
    XCTAssertEqual(details.splits.map(\.seconds).reduce(0, +), 1500, accuracy: 1)
    XCTAssertEqual(details.splits[2].seconds, 277.8, accuracy: 1)
  }

  func testTheSeriesIsEvenlySpacedAndWithinLimits() throws {
    let details = try XCTUnwrap(RunDetailsBuilder.build(recording(seconds: 7200)))
    XCTAssertEqual(details.series.count, RunDetailsBuilder.maximumPoints)
    XCTAssertEqual(details.series.first?.t, 0)
    XCTAssertEqual(details.series.last?.t, 7200)
    XCTAssertEqual(details.series.last?.m ?? 0, 25920, accuracy: 1)
    for (previous, next) in zip(details.series, details.series.dropFirst()) {
      XCTAssertLessThanOrEqual(previous.t, next.t)
      XCTAssertLessThanOrEqual(try XCTUnwrap(previous.m), try XCTUnwrap(next.m))
    }
    XCTAssertEqual(details.series[100].cad ?? 0, 170, accuracy: 2)
    XCTAssertEqual(details.cadence ?? 0, 170, accuracy: 1)
    XCTAssertNotNil(details.series[100].hr)
  }

  func testElevationIsRelativeToTheLowestPointAndIgnoresNoise() throws {
    var run = recording()
    // 40 m up over the first half, back down over the second, with 1 m of noise.
    run.altitude = stride(from: 0.0, through: 1500, by: 10).map { t in
      let climb = t <= 750 ? t / 750 * 40 : (1500 - t) / 750 * 40
      return .init(date: at(t), value: 120 + climb + (Int(t) % 20 == 0 ? 0.5 : -0.5))
    }
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    // Smoothing and the noise threshold take a few metres off the top.
    XCTAssertEqual(details.ascentMetres ?? 0, 40, accuracy: 5)
    XCTAssertEqual(details.descentMetres ?? 0, 40, accuracy: 5)
    let elevations = details.series.compactMap(\.el)
    XCTAssertEqual(elevations.min() ?? -1, 0, accuracy: 1)
    XCTAssertEqual(elevations.max() ?? 0, 40, accuracy: 1)
    XCTAssertNotNil(details.splits[0].ascentMetres)
  }

  func testHealthTotalsWinOverEstimates() throws {
    var run = recording()
    run.totals.heartRateAverage = 151.4
    run.totals.heartRateMaximum = 183
    run.totals.ascentMetres = 12
    run.totals.celsius = 21.26
    run.totals.humidityPercent = 64
    run.totals.condition = "Partly cloudy"
    run.totals.effort = 7
    run.totals.energyKcal = 355.4
    run.totals.distanceMetres = 5412.37
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertEqual(details.distanceMetres, 5412.4)
    XCTAssertEqual(details.heartRate, RunDetails.HeartRate(average: 151, maximum: 183))
    XCTAssertEqual(details.ascentMetres, 12)
    XCTAssertEqual(details.weather, RunDetails.Weather(celsius: 21.3, humidityPercent: 64, condition: "Partly cloudy"))
    XCTAssertEqual(details.effort, 7)
    XCTAssertEqual(details.energyKcal, 355)
  }

  func testValuesOutsideFitnessLimitsAreLeftOut() throws {
    var run = recording()
    run.heartRate = [.init(date: at(10), value: 400)]
    run.totals.effort = 12
    run.totals.celsius = 80
    run.totals.strideMetres = 9
    run.totals.distanceMetres = 600_000
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertNil(details.distanceMetres)
    XCTAssertNil(details.heartRate)
    XCTAssertNil(details.effort)
    XCTAssertNil(details.weather)
    XCTAssertNil(details.strideMetres)
    XCTAssertTrue(details.series.allSatisfy { $0.hr == nil })
  }

  func testPlannedStepsKeepTheirTargetsAndResults() throws {
    var run = recording()
    run.segments = [
      .init(
        index: 1, name: "Fast", metric: "distance", target: 1000, paceFast: 240, paceSlow: 255,
        interval: DateInterval(start: at(600), duration: 250), activeSeconds: 250, metres: 1000,
        ending: "targetReached"),
      .init(
        index: 0, name: " Warm up ", metric: "time", target: 600,
        interval: DateInterval(start: at(0), duration: 600), activeSeconds: 600, metres: 2160,
        ending: "runnerAdvanced"),
      .init(
        index: 2, name: "Broken", metric: "laps", target: 1,
        interval: DateInterval(start: at(850), duration: 60), activeSeconds: 60, metres: 200, ending: "targetReached"),
    ]
    let steps = try XCTUnwrap(RunDetailsBuilder.build(run)?.steps)
    XCTAssertEqual(steps.map(\.index), [0, 1])
    XCTAssertEqual(steps[0].name, "Warm up")
    XCTAssertEqual(steps[1].pace, RunDetails.Pace(fast: 240, slow: 255))
    XCTAssertEqual(steps[1].ending, "targetReached")
    XCTAssertNotNil(steps[1].heartRate)
  }

  func testCondensedSamplesKeepTheirReadingsSoSplitsAndHeartRateFollowEachInterval() throws {
    // An interval run: two fast kilometres at 4:00, two slow ones at 6:00,
    // which HealthKit condensed into one distance and one heart rate sample.
    // Health keeps each stretch of equal heart rate as one reading over
    // an interval.
    var readings: [RunRecording.Amount] = []
    var heart: [RunRecording.Amount] = []
    var t = 0.0
    for (metres, seconds, bpm) in [(2000.0, 480.0, 170.0), (2000.0, 720.0, 140.0)] {
      for step in stride(from: 0.0, to: seconds, by: 10) {
        readings.append(.init(start: at(t + step), end: at(t + step + 10), value: metres * 10 / seconds))
      }
      heart.append(.init(start: at(t), end: at(t + seconds), value: bpm))
      t += seconds
    }
    let distance = RunRecording.Sampled(
      whole: .init(start: at(0), end: at(t), value: 4000), series: readings)
    let heartRate = RunRecording.Sampled(whole: .init(start: at(0), end: at(0), value: 155), series: heart)
    var run = recording(seconds: t)
    run.distance = RunRecording.amounts([distance])
    run.heartRate = RunRecording.readings([heartRate])
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertEqual(details.splits.map(\.seconds), [240, 240, 360, 360])
    XCTAssertEqual(details.splits.compactMap(\.heartRate), [170, 170, 140, 140])
    XCTAssertEqual(details.series.compactMap(\.hr).count, details.series.count)
    // A sample that holds one reading is read as it is.
    XCTAssertEqual(RunRecording.amounts([.init(whole: distance.whole)]), [distance.whole])
  }

  func testHeartRateKeptOverAnIntervalCountsOnlyItsMovingTime() throws {
    // A five-minute kilometre at 170 bpm with a five-minute pause halfway.
    // Health kept 110 bpm over the pause, and took one reading inside it.
    let pause = DateInterval(start: at(150), duration: 300)
    var run = recording(seconds: 300, metresPerTenSeconds: 1000.0 / 30, pauses: [pause])
    let kept = RunRecording.Sampled(
      whole: .init(start: at(0), end: at(0), value: 150),
      series: [
        .init(start: at(0), end: at(150), value: 170),
        .init(start: at(150), end: at(450), value: 110),
        .init(start: at(450), end: at(600), value: 170),
      ])
    run.heartRate = RunRecording.readings([kept]) + [.init(date: at(300), value: 110)]
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertEqual(details.splits.map(\.seconds), [300])
    XCTAssertEqual(details.splits.map(\.heartRate), [170])
    XCTAssertEqual(details.heartRate, RunDetails.HeartRate(average: 170, maximum: 170))
  }

  func testAdjacentHeartRateIntervalsEachCountOnlyForTheirOwnStep() throws {
    // Four minutes fast at 180 bpm, then a one-minute recovery at 120 bpm,
    // each kept by Health as one reading over its interval.
    var run = recording(seconds: 300)
    let kept = RunRecording.Sampled(
      whole: .init(start: at(0), end: at(0), value: 150),
      series: [
        .init(start: at(0), end: at(240), value: 180),
        .init(start: at(240), end: at(300), value: 120),
      ])
    run.heartRate = RunRecording.readings([kept])
    run.segments = [
      .init(
        index: 0, name: "Fast", metric: "time", target: 240, interval: DateInterval(start: at(0), duration: 240),
        activeSeconds: 240, metres: 864, ending: "targetReached"),
      .init(
        index: 1, name: "Recover", metric: "time", target: 60, interval: DateInterval(start: at(240), duration: 60),
        activeSeconds: 60, metres: 216, ending: "runEnded"),
    ]
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertEqual(details.steps?.map(\.heartRate), [180, 120])
  }

  func testARunWithoutDistanceStillHasItsTimesAndHeartRate() throws {
    var run = recording()
    run.distance = []
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    XCTAssertEqual(details.splits, [])
    XCTAssertTrue(details.series.allSatisfy { $0.m == nil })
    XCTAssertNotNil(details.heartRate)
    let json = try XCTUnwrap(
      JSONSerialization.jsonObject(with: JSONEncoder().encode(details)) as? [String: Any])
    let point = try XCTUnwrap((json["series"] as? [[String: Any]])?.last)
    XCTAssertNil(point["m"])
  }

  func testEncodingLeavesOutMissingValues() throws {
    var run = recording()
    run.heartRate = []
    let details = try XCTUnwrap(RunDetailsBuilder.build(run))
    let json = try XCTUnwrap(
      JSONSerialization.jsonObject(with: JSONEncoder().encode(details)) as? [String: Any])
    XCTAssertNil(json["heartRate"])
    XCTAssertNil(json["weather"])
    XCTAssertNil(json["steps"])
    XCTAssertNil(json["distanceMetres"])
    XCTAssertNotNil(json["splits"])
    let point = try XCTUnwrap((json["series"] as? [[String: Any]])?.first)
    XCTAssertNil(point["hr"])
  }
}

final class RunDetailsSyncTests: XCTestCase {
  private func harness() -> Harness { Harness(now: noon, cutoff: cutoff) }
  private let details = RunDetailsBuilder.build(recording())!

  private func sentDetails(_ h: Harness) -> [[String: Any]] {
    h.fitness.received.flatMap { (($0.body["data"] as? [String: Any])?["workouts"] as? [[String: Any]]) ?? [] }
      .compactMap { $0["details"] as? [String: Any] }
  }

  func testRunsGoWithoutDetailsUntilFitnessStoresThem() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start))
    h.health.details(Sample.id(1), details)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.sentRefs, [Sample.run(1, noon).ref])
    XCTAssertTrue(sentDetails(h).isEmpty)
    XCTAssertEqual(h.health.detailReads, 0)
    XCTAssertNil(h.state.runDetails)
  }

  func testRunsSentBeforeGoAgainWithDetailsOnceFitnessStoresThem() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start), Sample.run(2, date("2026-11-19T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    try await h.engine().run(mode: .foreground)
    h.fitness.storeRunDetails(true)
    h.health.add(Sample.run(3, date("2026-11-20T06:00:00+10:00")))
    try await h.engine().run(mode: .foreground)
    // Run 3 went without details, since the reply that said Fitness
    // stores them was its own. Then every run went again with details.
    let refs = h.fitness.sentRefs
    XCTAssertEqual(refs.filter { $0 == Sample.run(1, noon).ref }.count, 2)
    XCTAssertEqual(refs.filter { $0 == Sample.run(3, noon).ref }.count, 2)
    XCTAssertEqual(sentDetails(h).count, 2)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    // The resent runs' outcomes don't count in the summary.
    XCTAssertNil(h.state.history.last?.counts["run.already_imported"])
    // Later runs carry their details the first time.
    let before = h.fitness.received.count
    h.health.add(Sample.run(4, date("2026-11-20T07:00:00+10:00")))
    h.health.details(Sample.id(4), details)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.received.count, before + 1)
    XCTAssertEqual(sentDetails(h).count, 3)
  }

  func testResendingHoldsAFewRunsPerRequestAndResumesAfterAStop() async throws {
    var h = harness()
    h.limits.detailedRuns = 2
    for day in 11...15 {
      h.health.add(Sample.run(day, date("2026-11-\(day)T06:00:00+10:00")))
      h.health.details(Sample.id(day), details)
    }
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    let sent = h.fitness.received.count
    // The second resend request's reply is lost.
    h.fitness.script(.pass, .loseReply)
    var state = h.state
    state.runDetails = RunDetailsProgress()
    try h.storage.save(state)
    await XCTAssertThrowsRunStop(try await h.engine().run(mode: .foreground))
    XCTAssertEqual(h.fitness.received.count, sent + 2)
    try await h.engine().run(mode: .foreground)
    let resent = h.fitness.received.dropFirst(sent)
    XCTAssertTrue(resent.allSatisfy { $0.refs.count <= 2 })
    XCTAssertEqual(h.fitness.received.count, sent + 4)
    XCTAssertEqual(h.state.runDetails?.resent, true)
  }

  func testSyncNowWithNothingNewLearnsThatFitnessStoresDetails() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start))
    h.health.details(Sample.id(1), details)
    try await h.engine().run(mode: .foreground)
    XCTAssertNil(h.state.runDetails)
    h.fitness.storeRunDetails(true)
    // An automatic sync with nothing to send makes no request.
    let sent = h.fitness.received.count
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.received.count, sent)
    // Sync now asks with an empty request, then resends with details.
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(h.fitness.received[sent].refs, [])
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertEqual(sentDetails(h).count, 1)
  }

  func testSyncNowSendsRecentRunsAgainForWhatHealthAddedLater() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start), Sample.run(2, date("2026-11-12T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    // The runner rates run 1 on the Watch after it synced.
    var rated = details
    rated.effort = 7
    h.health.details(Sample.id(1), rated)
    let sent = h.fitness.received.count
    // An automatic sync sends nothing again.
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.received.count, sent)
    // Sync now sends the last few days' runs again, so run 2 stays as it was.
    try await h.engine().run(mode: .foreground, force: true)
    let resent = h.fitness.received.dropFirst(sent).flatMap(\.refs)
    XCTAssertTrue(resent.contains(Sample.run(1, noon).ref))
    XCTAssertFalse(resent.contains(Sample.run(2, noon).ref))
    XCTAssertEqual(sentDetails(h).last?["effort"] as? Double, 7)
    XCTAssertNil(h.state.history.last?.counts["run.already_imported"])
  }

  func testSyncNowSendsTheRecentRunsBeforeAskingWhetherFitnessStoresTheWorkoutDistance() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start))
    h.health.details(Sample.id(1), details)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertNil(h.state.workoutDistance)
    var rated = details
    rated.effort = 7
    h.health.details(Sample.id(1), rated)
    // The first request's reply is lost, so Sync now stops there.
    let sent = h.fitness.received.count
    h.fitness.script(.loseReply)
    await XCTAssertThrowsRunStop(try await h.engine().run(mode: .foreground, force: true))
    XCTAssertEqual(h.fitness.received.count, sent + 1)
    XCTAssertEqual(h.fitness.received[sent].refs, [Sample.run(1, noon).ref])
    XCTAssertEqual(sentDetails(h).last?["effort"] as? Double, 7)
  }

  func testTheStatusScreenOffersRunDetailAccessOnceFitnessStoresDetailsUntilTheAppHasAsked() async throws {
    let h = harness()
    // An iPhone connected before run details hasn't been asked.
    h.health.detailAccessAsked(false)
    h.health.add(Sample.run(1, start))
    h.health.details(Sample.id(1), details)
    try await h.engine().run(mode: .foreground)
    // Until Fitness stores details, nothing is offered.
    let beforeFitness = await h.health.offersRunDetailAccess(for: h.state)
    XCTAssertFalse(beforeFitness)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertNotNil(h.state.runDetails)
    XCTAssertNil(h.state.runDetails?.resent)
    let offered = await h.health.offersRunDetailAccess(for: h.state)
    XCTAssertTrue(offered)
    // Health can't be checked while the iPhone is locked, so nothing is offered.
    h.health.lock(true)
    let whileLocked = await h.health.offersRunDetailAccess(for: h.state)
    XCTAssertFalse(whileLocked)
    h.health.lock(false)
    // Once asked, whatever the answer, the offer goes and the next sync
    // sends the runs again with their details.
    h.health.detailAccessAsked(true)
    let afterAsking = await h.health.offersRunDetailAccess(for: h.state)
    XCTAssertFalse(afterAsking)
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertEqual(sentDetails(h).count, 1)
  }

  func testRunsSentWithoutADistanceGoAgainWithDetails() async throws {
    let h = harness()
    h.health.distanceStart(.answered(nil))
    h.health.add(Sample.run(1, start, km: RunDistance.none))
    h.health.details(Sample.id(1), details)
    var state = try XCTUnwrap(h.storage.load())
    state.approvedWithoutDistance = [Sample.id(1).uuidString.lowercased()]
    try h.storage.save(state)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.sentRefs.count, 1)
    XCTAssertTrue(h.state.approvedWithoutDistance.isEmpty)
    let withoutDistance = h.state.runsWithoutDistance
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(sentDetails(h).count, 1)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertEqual(h.state.runsWithoutDistance, withoutDistance)
  }

  func testResendingWaitsUntilTheAppAsksForTheHealthTypesDetailsRead() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start))
    h.health.details(Sample.id(1), details)
    h.health.detailAccessAsked(false)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertNotNil(h.state.runDetails)
    XCTAssertNil(h.state.runDetails?.resent)
    XCTAssertTrue(sentDetails(h).isEmpty)
    h.health.detailAccessAsked(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertEqual(sentDetails(h).count, 1)
  }

  func testEveryRunGoesAgainOnceFitnessStoresTheWorkoutDistance() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start), Sample.run(2, date("2026-11-19T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertNil(h.state.workoutDistance)
    XCTAssertEqual(sentDetails(h).count, 2)
    // Fitness raises to records contract 18. A new run's reply says so,
    // and the same sync sends every earlier run again with its details.
    h.fitness.storeWorkoutDistance(true)
    h.health.add(Sample.run(3, date("2026-11-20T06:00:00+10:00")))
    h.health.details(Sample.id(3), details)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.workoutDistance?.resent, true)
    let refs = h.fitness.sentRefs
    XCTAssertEqual(refs.filter { $0 == Sample.run(1, noon).ref }.count, 3)
    XCTAssertEqual(refs.filter { $0 == Sample.run(3, noon).ref }.count, 2)
    XCTAssertEqual(sentDetails(h).count, 6)
    XCTAssertNil(h.state.history.last?.counts["run.already_imported"])
    // It happens once: later syncs send only what's new.
    let before = h.fitness.received.count
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.received.count, before)
  }

  func testOneResendCarriesTheDistanceWhenFitnessAlreadyStoresItOnTheFirstReply() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start), Sample.run(2, date("2026-11-19T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    h.fitness.storeRunDetails(true)
    h.fitness.storeWorkoutDistance(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertEqual(h.state.workoutDistance?.resent, true)
    // The backfill sent each run without details, then the resend once with them.
    XCTAssertEqual(h.fitness.sentRefs.filter { $0 == Sample.run(1, noon).ref }.count, 2)
    XCTAssertEqual(sentDetails(h).count, 2)
  }

  func testSyncNowWithNothingNewLearnsThatFitnessStoresTheWorkoutDistance() async throws {
    let h = harness()
    h.health.add(Sample.run(1, date("2026-11-12T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(sentDetails(h).count, 1)
    h.fitness.storeWorkoutDistance(true)
    // An automatic sync with nothing to send makes no request.
    let sent = h.fitness.received.count
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.fitness.received.count, sent)
    // Sync now asks with an empty request, then sends the run again.
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(h.fitness.received[sent].refs, [])
    XCTAssertEqual(h.state.workoutDistance?.resent, true)
    XCTAssertEqual(sentDetails(h).count, 2)
  }

  func testASplitRequestWhoseFirstHalfWentBeforeTheRaiseLeavesTheDistanceResendToRun() async throws {
    let h = harness()
    h.health.add(Sample.run(1, start), Sample.run(2, date("2026-11-19T06:00:00+10:00")))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    try await h.engine().run(mode: .foreground)
    h.fitness.storeRunDetails(true)
    let probe = h.fitness.received.count + 1
    // The first resend request is too large, so it goes in halves, and
    // Fitness stores 18 between them.
    h.fitness.script(
      .pass, .reply(HTTPReply(status: 413, body: Data(#"{"error":"big","code":"payload_too_large"}"#.utf8))))
    let fitness = h.fitness
    fitness.onRequest { count in if count == probe + 1 { fitness.storeWorkoutDistance(true) } }
    try await h.engine().run(mode: .foreground, force: true)
    fitness.onRequest(nil)
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertNil(h.state.workoutDistance)
    // Run 1 went before the raise, so a later reply starts the distance resend.
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(h.state.workoutDistance?.resent, true)
    // Both halves, the distance resend, then Sync now's recent runs.
    XCTAssertEqual(sentDetails(h).count, 6)
  }

  func testTheDistanceResendResumesAfterAStopAndFollowsAnUnfinishedDetailsResend() async throws {
    var h = harness()
    h.limits.detailedRuns = 2
    for day in 11...15 {
      h.health.add(Sample.run(day, date("2026-11-\(day)T06:00:00+10:00")))
      h.health.details(Sample.id(day), details)
    }
    try await h.engine().run(mode: .foreground)
    // The details resend stopped part way, then Fitness stored 18.
    var state = h.state
    state.runDetails = RunDetailsProgress()
    state.runDetails?.through = date("2026-11-13T06:00:00+10:00").addingTimeInterval(0.001)
    try h.storage.save(state)
    h.fitness.storeRunDetails(true)
    h.fitness.storeWorkoutDistance(true)
    let sent = h.fitness.received.count
    // The details resend's reply says Fitness stores 18. The second
    // distance resend request's reply is lost.
    h.fitness.script(.pass, .pass, .loseReply)
    await XCTAssertThrowsRunStop(try await h.engine().run(mode: .foreground, force: true))
    XCTAssertEqual(h.state.runDetails?.resent, true)
    XCTAssertNotNil(h.state.workoutDistance)
    XCTAssertNil(h.state.workoutDistance?.resent)
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(h.state.workoutDistance?.resent, true)
    let resent = h.fitness.received.dropFirst(sent)
    XCTAssertTrue(resent.allSatisfy { $0.refs.count <= 2 })
    // Days 14 and 15 finished the details resend; then 11 to 15 went
    // again, the lost request's two runs twice.
    let refs = resent.flatMap(\.refs)
    XCTAssertEqual(refs.filter { $0 == Sample.run(11, noon).ref }.count, 1)
    XCTAssertEqual(refs.filter { $0 == Sample.run(13, noon).ref }.count, 2)
    XCTAssertEqual(refs.filter { $0 == Sample.run(15, noon).ref }.count, 2)
  }

  func testARunWhoseDistanceCantBeReadYetHoldsTheResendUntilALaterSync() async throws {
    let h = harness()
    let later = date("2026-11-19T06:00:00+10:00")
    h.health.add(Sample.run(1, start), Sample.run(2, later))
    h.health.details(Sample.id(1), details)
    h.health.details(Sample.id(2), details)
    try await h.engine().run(mode: .foreground)
    h.health.replace(Sample.run(2, later, km: .unknown))
    h.fitness.storeRunDetails(true)
    try await h.engine().run(mode: .foreground, force: true)
    XCTAssertEqual(sentDetails(h).count, 1)
    XCTAssertNil(h.state.runDetails?.resent)
    XCTAssertEqual(h.state.runDetails?.through, later)
    h.health.replace(Sample.run(2, later))
    try await h.engine().run(mode: .foreground)
    XCTAssertEqual(sentDetails(h).count, 2)
    XCTAssertEqual(h.state.runDetails?.resent, true)
  }
}
