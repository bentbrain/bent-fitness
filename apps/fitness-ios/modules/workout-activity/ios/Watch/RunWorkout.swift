import Foundation
import HealthKit
import SwiftUI
import WatchKit

@MainActor
final class RunWorkout: NSObject, ObservableObject, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
  @Published private(set) var plan: RunPlan?
  @Published private(set) var starting = false
  @Published private(set) var waitingToStart = false
  @Published private(set) var paused = false
  @Published private(set) var saving = false
  /// A run message replaces an earlier iPhone command error.
  @Published private(set) var message: String? {
    didSet { if message != nil { WatchConnection.shared.clearCommandError() } }
  }
  @Published private(set) var seconds = 0.0
  @Published private(set) var metres = 0.0
  @Published private(set) var paceFeedback: String?
  @Published private(set) var halfway: HalfwayTracking?
  @Published private(set) var routeStatus: RunRoute.Status?
  @Published private(set) var progress = RunProgress()
  /// When the runner last moved, while the Watch asks whether the run is finished.
  @Published var askedStop: RunIdle.Stop?
  /// Times the next step's announcement and the countdown taps before each change.
  var countdown = RunStepCountdown()
  /// System uptime of the last cue haptic.
  var lastCueHaptic = -Double.infinity
  /// True when the last cue haptic was a countdown tap.
  var lastCueWasCountdown = false
  /// System uptime of the last wake sent to iPhone.
  var lastPhoneWake = -Double.infinity
  /// The saved run waiting for an effort score.
  @Published var finishedRun: HKWorkout?
  @Published var voice = UserDefaults.standard.object(forKey: "runVoice") as? Bool ?? true {
    didSet {
      UserDefaults.standard.set(voice, forKey: "runVoice")
      if !voice { cancelCue() }
    }
  }

  private let health: HKHealthStore
  private let coordinator: WatchSessionCoordinator
  private let distance = HKQuantityType(.distanceWalkingRunning)
  private let routeType = HKSeriesType.workoutRoute()
  private static let ioQueue = DispatchQueue(label: "build.bent.fitness.watch.runCheckpoint", qos: .utility)
  private(set) var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?
  private var route: RunRoute?
  private var altimeter: RunAltimeter?
  private var weather: RunWeather?
  private var pendingStart: (plan: RunPlan, expiresAt: Date)?
  private var pendingStartTimer: Task<Void, Never>?
  private var watchForeground = false
  private var startedAt: Date?
  private let stepIndexKey = "build.bent.fitness.runStep.index"
  private var pauseRequested = false
  private var clock: Task<Void, Never>?
  private var collecting = false
  var idle = RunIdle()
  /// The end chosen for a run finished late.
  private var plannedEnd: RunIdle.Stop?
  var lastInstructionSeconds = 0.0
  /// Identifies the run that sent a cue. A new run ignores answers about earlier cues.
  private(set) var cueRun = UUID()
  var splits = RunSplits()

  private struct Checkpoint: Codable {
    let startedAt: Date
    let plan: RunPlan
    let progress: RunProgress
    let halfway: HalfwayTracking?
    let routeHasLocations: Bool?
    let splits: RunSplits?
    let elevation: ElevationGain?
    let weather: RunWeatherState?
    let idle: RunIdle?
  }

  private let checkpointURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)
    .first?.appendingPathComponent("active-run.json")

  private func checkpoint() -> Checkpoint? {
    guard let checkpointURL, let data = try? Data(contentsOf: checkpointURL) else { return nil }
    return try? JSONDecoder().decode(Checkpoint.self, from: data)
  }

  func saveCheckpoint() {
    guard let startedAt, let plan, let url = checkpointURL else { return }
    let value = Checkpoint(startedAt: startedAt, plan: plan, progress: progress, halfway: halfway,
      routeHasLocations: route?.hasLocations, splits: splits, elevation: altimeter?.gain,
      weather: weather?.state, idle: idle)
    Self.ioQueue.async {
      guard let data = try? JSONEncoder().encode(value) else { return }
      do {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
        var target = url
        var resourceValues = URLResourceValues()
        resourceValues.isExcludedFromBackup = true
        try target.setResourceValues(resourceValues)
      } catch {
        // The in-progress workout can continue if the Watch cannot write a checkpoint.
      }
    }
  }

  private func clearCheckpoint() {
    guard let checkpointURL else { return }
    Self.ioQueue.async {
      try? FileManager.default.removeItem(at: checkpointURL)
    }
  }

  init(coordinator: WatchSessionCoordinator, health: HKHealthStore = HKHealthStore()) {
    self.health = health
    self.coordinator = coordinator
    super.init()
    coordinator.onIdle { [weak self] in
      self?.startPendingRun()
    }
  }

  func start(_ chosen: RunPlan) async {
    guard !starting, session == nil, !saving, chosen.isCurrent else { return }
    starting = true
    defer { starting = false }
    guard let run = await prepareRunStart(chosen) else { return }
    defer {
      if session == nil { coordinator.end(.run) }
    }
    message = nil
    // Wake iPhone early so AVAudioSession and voice selection are ready before step 1 announces.
    if voice, let scope = run.voiceScope {
      lastPhoneWake = ProcessInfo.processInfo.systemUptime
      WatchConnection.shared.wakeForCues(scope: scope)
    }
    guard HKHealthStore.isHealthDataAvailable() else {
      message = "Apple Health is unavailable on this Watch."
      return
    }
    do {
      try await health.requestAuthorization(toShare: RunHealthTypes.share, read: RunHealthTypes.read)
      guard health.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized else {
        message = "Allow byo.fitness to save workouts in Apple Health, then try again."
        return
      }
      guard session == nil, readyToStart(run) != nil else { return }
      prepareRoute()
      await route?.requestPermissionBeforeStart()
      guard session == nil, let run = readyToStart(run) else {
        route = nil
        return
      }
      guard run.isCurrent else {
        route = nil
        message = "Open byo.fitness on iPhone to load today's run."
        return
      }
      let configuration = HKWorkoutConfiguration()
      configuration.activityType = .running
      configuration.locationType = .outdoor
      let workout = try HKWorkoutSession(healthStore: health, configuration: configuration)
      let live = attach(workout)
      let start = Date()
      startedAt = start
      plan = run
      progress = RunProgress()
      progress.beginRecording(at: start)
      countdown = RunStepCountdown()
      halfway = HalfwayTracking(plan: run)
      seconds = 0
      lastInstructionSeconds = 0
      metres = 0
      splits = RunSplits()
      idle = RunIdle()
      altimeter = RunAltimeter()
      cueRun = UUID()
      RunSpeech.shared.cancel()
      weather = RunWeather { [weak self] in self?.saveCheckpoint() }
      finishedRun = nil
      paused = false
      saveCheckpoint()
      route?.startLocationUpdates()
      workout.startActivity(with: start)
      try await live.beginCollection(at: start)
      guard session === workout, !saving else { return }
      connectRoute(to: live)
      collecting = true
      route?.resume(at: start)
      altimeter?.resume()
      keepPhoneReady(force: true)
      announceStep()
      startClock()
    } catch {
      session?.end()
      builder?.discardWorkout()
      reset()
      message = "The run could not start. Check Apple Health access and try again."
    }
  }

  private func attach(_ workout: HKWorkoutSession) -> HKLiveWorkoutBuilder {
    WatchConnection.shared.dismissCommandErrors()
    let live = workout.associatedWorkoutBuilder()
    live.dataSource = HKLiveWorkoutDataSource(healthStore: health, workoutConfiguration: workout.workoutConfiguration)
    live.delegate = self
    workout.delegate = self
    session = workout
    builder = live
    return live
  }

  private func prepareRoute(recoveredLocations: Bool = false, recovering: Bool = false) {
    guard health.authorizationStatus(for: routeType) == .sharingAuthorized else {
      routeStatus = .healthAccess
      return
    }
    route = RunRoute(recoveredLocations: recoveredLocations, recovering: recovering,
      isRunning: { [weak self] in self?.session?.state == .running && self?.pauseRequested == false },
      isForeground: { [weak self] in self?.watchForeground == true },
      didStartRecording: { [weak self] in self?.saveCheckpoint() },
      // The weather origin saves with the checkpoint before the route data does.
      didAcceptFirstLocation: { [weak self] location in self?.weather?.update(near: location) },
      statusChanged: { [weak self] status in
        if self?.routeStatus != status { self?.routeStatus = status }
      })
  }

  private func connectRoute(to live: HKLiveWorkoutBuilder) {
    guard let route else { return }
    guard let routeBuilder = live.seriesBuilder(for: routeType) as? HKWorkoutRouteBuilder else {
      route.stop()
      self.route = nil
      routeStatus = .unavailable
      return
    }
    route.connect(routeBuilder)
  }

  func setWatchForeground(_ foreground: Bool) {
    watchForeground = foreground
    if foreground {
      route?.refreshRecording()
      startPendingRun()
    }
  }

  func recover(_ workout: HKWorkoutSession) async {
    guard !starting, session == nil else {
      coordinator.end(.run)
      return
    }
    starting = true
    defer {
      starting = false
      if session == nil { coordinator.end(.run) }
    }
    let live = attach(workout)
    clearPendingStart()
    let start = live.startDate ?? workout.startDate ?? Date()
    startedAt = start
    let saved = checkpoint().flatMap { abs($0.startedAt.timeIntervalSince(start)) < 1 ? $0 : nil }
    plan = saved?.plan ?? RunPlan(
      scope: "", voiceScope: nil, day: "", expiresAt: 0, distanceGoalMetres: nil,
      run: RunPlan.Workout(name: "Recovered run", steps: []), planSessionId: nil, label: nil,
      watchSpeech: nil
    )
    progress = saved?.progress ?? RunProgress()
    countdown = RunStepCountdown()
    halfway = saved?.halfway
    paused = workout.state == .paused
    let recoveredAt = Date()
    seconds = live.elapsedTime(at: recoveredAt)
    metres = recordedDistance(live)
    if step != nil {
      if progress.index == 0 {
        progress.beginRecording(at: start)
      } else {
        progress.beginRecording(at: recoveredAt, seconds: seconds, metres: metres)
      }
    }
    lastInstructionSeconds = seconds
    splits = saved?.splits ?? RunSplits(seconds: seconds, metres: metres)
    idle = saved?.idle ?? RunIdle()
    // The checkpoint can be older than the last movement.
    if metres - (idle.stop?.metres ?? 0) >= RunIdle.movingMetres { idle.restart(at: recoveredAt, metres: metres) }
    altimeter = RunAltimeter(gain: saved?.elevation ?? ElevationGain())
    cueRun = UUID()
    weather = RunWeather(state: saved?.weather ?? RunWeatherState()) { [weak self] in self?.saveCheckpoint() }
    collecting = true
    prepareRoute(recoveredLocations: saved?.routeHasLocations ?? false, recovering: true)
    connectRoute(to: live)
    saveCheckpoint()
    if workout.state == .ended || workout.state == .stopped {
      await saveWorkout(live, at: workout.endDate ?? Date())
    } else {
      if !paused {
        route?.resume(at: .now)
        altimeter?.resume()
      }
      startClock()
    }
  }

  private func startClock() {
    clock = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(500))
        guard !Task.isCancelled, let self else { return }
        self.updateProgress()
        if self.collecting { self.checkIdle() }
      }
    }
  }

  func pauseOrResume() {
    guard collecting, !saving, let session else { return }
    if paused && session.state == .paused {
      session.resume()
    } else if !paused && session.state == .running {
      pauseRequested = true
      route?.pause()
      session.pause()
    }
  }

  func nextStep() {
    guard collecting, !saving, !paused, step != nil, let builder else { return }
    let date = Date()
    seconds = max(seconds, builder.elapsedTime(at: date))
    metres = max(metres, recordedDistance(builder))
    advanceStep(at: date, ending: .runnerAdvanced)
  }

  private func advanceStep(at date: Date, ending: RunProgress.StepEnding) {
    paceFeedback = nil
    let announced = countdown.spokeNext(during: progress.index)
    progress.advance(at: date, seconds: seconds, metres: metres, ending: ending)
    saveCheckpoint()
    cueStepChange(announcedEarly: announced)
  }

  func toggleHalfwayTracking() {
    guard collecting, !saving, !paused, !pauseRequested, session?.state == .running,
      halfway?.announced == false, let builder else { return }
    metres = max(metres, recordedDistance(builder))
    halfway?.togglePause(at: metres)
    saveCheckpoint()
    WKInterfaceDevice.current().play(.click)
    // A long detour can put the runner past the adjusted turnaround.
    updateProgress()
  }

  /// Ends the run now, or when the runner last moved.
  func finish(at stop: RunIdle.Stop? = nil) {
    guard collecting, !saving else { return }
    plannedEnd = stop
    saving = true
    clock?.cancel()
    route?.stop()
    session?.stopActivity(with: stop?.date ?? .now)
  }

  func startFailed() {
    if session == nil {
      message = "Open byo.fitness on iPhone and try again."
    }
  }

  private func recordedDistance(_ builder: HKLiveWorkoutBuilder) -> Double {
    builder.statistics(for: distance)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0
  }

  private func updateProgress() {
    guard collecting, !paused, !saving, let builder else { return }
    let nextMetres = max(metres, recordedDistance(builder))
    if nextMetres != metres { metres = nextMetres }
    let date = Date()
    let elapsed = max(seconds, builder.elapsedTime(at: date))
    if elapsed != seconds { seconds = elapsed }
    if !pauseRequested, session?.state == .running, let cue = halfway?.takeCue(at: metres, metresLeft: halfwayMetresLeft) {
      saveCheckpoint()
      instruction(cue)
    }
    weather?.update(near: route?.firstLocation)
    keepPhoneReady()
    if let step, progress.remaining(step, seconds: seconds, metres: metres) <= 0 {
      advanceStep(at: date, ending: .targetReached)
    } else if let step {
      // A pause stops the countdown as soon as the runner asks for it.
      if !pauseRequested { playCountdown(step) }
      // Pace feedback stays quiet in a step's final seconds, around the next step's cues.
      if seconds - lastInstructionSeconds >= 6, secondsLeft(in: step) > RunStepCountdown.lead,
        let cue = progress.paceCue(step, seconds: seconds, metres: metres) {
        paceFeedback = cue.rawValue
        say(cue.rawValue)
        saveCheckpoint()
      }
    }
    updateSplits()
  }

  private func saveWorkout(_ builder: HKLiveWorkoutBuilder, at date: Date) async {
    saving = true
    collecting = false
    clock?.cancel()
    route?.stop()
    await route?.drain()
    // Steps around the house after an earlier end aren't part of the run.
    let finalMetres = plannedEnd?.metres ?? recordedDistance(builder)
    if step != nil {
      progress.endStep(at: date, seconds: builder.elapsedTime(at: date), metres: finalMetres, ending: .runEnded)
    }
    if plannedEnd != nil { progress.trim(to: date, metres: finalMetres) { builder.elapsedTime(at: $0) } }
    saveCheckpoint()
    let segmentsSaved = await saveSegments(builder)
    altimeter?.pause()
    await weather?.finish(near: route?.firstLocation)
    var metadata = (altimeter?.metadata ?? [:]).merging(weather?.metadata ?? [:]) { first, _ in first }
    if let planSessionId = plan?.planSessionId { metadata["build.bent.fitness.planSessionId"] = planSessionId }
    if !metadata.isEmpty { try? await builder.addMetadata(metadata) }
    do {
      do {
        try await builder.endCollection(at: date)
      } catch where plannedEnd != nil {
        // A run kept to the present is better than none.
        try await builder.endCollection(at: .now)
      }
      // Finishing the workout also finishes the route, which comes from this
      // builder's series builder, including while the Watch is locked.
      let workout = try await builder.finishWorkout()
      // Apple Health takes an effort score from watchOS 11.
      if #available(watchOS 11.0, *) { askForEffort(workout, start: builder.startDate ?? startedAt ?? date, end: date) }
      let waiting = splits.flush(seconds: builder.elapsedTime(at: date), metres: finalMetres)
      showSaveResult(segmentsSaved: segmentsSaved, routeResult: route?.result() ?? .notRecorded, waitingSplits: waiting)
    } catch {
      builder.discardWorkout()
      message = "Apple Health could not save this run."
    }
    if session?.state == .stopped { session?.end() }
    reset()
  }

  private func reset() {
    clock?.cancel()
    clock = nil
    clearCheckpoint()
    startedAt = nil
    session = nil
    RunMirror.shared.stop()
    builder = nil
    route?.stop()
    route = nil
    altimeter?.pause()
    altimeter = nil
    weather?.cancel()
    weather = nil
    routeStatus = nil
    plan = nil
    paceFeedback = nil
    halfway = nil
    idle = RunIdle()
    askedStop = nil
    plannedEnd = nil
    pauseRequested = false
    paused = false
    saving = false
    collecting = false
    coordinator.end(.run)
  }

  nonisolated func workoutSession(
    _ workoutSession: HKWorkoutSession,
    didChangeTo toState: HKWorkoutSessionState,
    from fromState: HKWorkoutSessionState,
    date: Date
  ) {
    Task { @MainActor in
      guard session === workoutSession else { return }
      switch toState {
      case .paused:
        paused = workoutSession.state == .paused
        pauseRequested = false
        if paused {
          idle.restart(at: date, metres: metres)
          route?.pause()
          altimeter?.pause()
          cancelCue()
          countdown.pause()
        }
      case .running:
        paused = workoutSession.state == .paused
        if !paused {
          idle.restart(at: date, metres: metres)
          route?.resume(at: date)
          altimeter?.resume()
          // Resuming samples the step at once, so a re-armed announcement has its full window.
          updateProgress()
        }
      case .stopped, .ended:
        guard collecting, let builder else {
          if !saving { reset() }
          return
        }
        // Stop duplicate end callbacks without hiding the saving state.
        collecting = false
        await saveWorkout(builder, at: plannedEnd?.date ?? date)
      default:
        break
      }
    }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    Task { @MainActor in
      guard session === workoutSession else { return }
      // A competing workout ends this session. The ended callback saves collected data.
      message = "The Watch ended this workout."
    }
  }

  /// Answers to run cue messages iPhone sends back through the mirrored run.
  nonisolated func workoutSession(
    _ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]
  ) {
    Task { @MainActor in
      guard session === workoutSession else { return }
      for item in data { RunMirror.shared.route.receive(item) }
    }
  }

  nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

  nonisolated func workoutBuilder(
    _ workoutBuilder: HKLiveWorkoutBuilder,
    didCollectDataOf collectedTypes: Set<HKSampleType>
  ) {
    guard collectedTypes.contains(distance) else { return }
    Task { @MainActor in
      guard collecting, !paused, !saving, let builder = self.builder else { return }
      let nextMetres = max(self.metres, self.recordedDistance(builder))
      if nextMetres != self.metres { self.metres = nextMetres }
    }
  }
}

extension RunWorkout {
  func dismissMessage() {
    message = nil
  }

  func report(_ text: String) {
    message = text
  }
}

private extension RunWorkout {
  func saveSegments(_ builder: HKLiveWorkoutBuilder) async -> Bool {
    let steps = plan?.run.steps ?? []
    let saved = Set(builder.workoutEvents.compactMap { event in
      event.type == .segment ? event.metadata?[stepIndexKey] as? Int : nil
    })
    let events = progress.segments.compactMap { segment -> HKWorkoutEvent? in
      guard steps.indices.contains(segment.index), !saved.contains(segment.index) else { return nil }
      let step = steps[segment.index]
      let prefix = "build.bent.fitness.runStep."
      var metadata: [String: Any] = [
        stepIndexKey: segment.index,
        prefix + "name": step.name,
        prefix + "metric": step.metric.rawValue,
        prefix + "target": step.target,
        prefix + "activeSeconds": segment.seconds,
        prefix + "distanceMetres": segment.metres,
        prefix + "ending": segment.ending.rawValue,
      ]
      if let pace = step.pace {
        metadata[prefix + "paceFastSecondsPerKm"] = pace.fast
        metadata[prefix + "paceSlowSecondsPerKm"] = pace.slow
      }
      return HKWorkoutEvent(type: .segment, dateInterval: segment.interval, metadata: metadata)
    }
    guard !events.isEmpty else { return true }
    do {
      try await builder.addWorkoutEvents(events)
      return true
    } catch {
      return false
    }
  }

  func prepareRunStart(_ chosen: RunPlan) async -> RunPlan? {
    // Pull any run edits made moments ago on iPhone before validating the plan.
    if WatchConnection.shared.reachable, WatchConnection.shared.snapshotFreshness == .cached {
      _ = await WatchConnection.shared.fetchFreshSnapshot()
    }
    guard let run = readyToStart(chosen) else { return nil }
    guard coordinator.begin(.run) else {
      queuePendingStart(run, waitingForSession: true)
      return nil
    }
    return run
  }

  func queuePendingStart(_ run: RunPlan, waitingForSession: Bool, expiresAt: Date? = nil) {
    pendingStartTimer?.cancel()
    let deadline = expiresAt ?? .now.addingTimeInterval(45)
    pendingStart = (run, deadline)
    waitingToStart = waitingForSession
    if waitingForSession {
      message = nil
      let remaining = max(0, deadline.timeIntervalSinceNow)
      pendingStartTimer = Task { [weak self] in
        try? await Task.sleep(for: .seconds(remaining))
        guard let self, !Task.isCancelled, self.pendingStart != nil else { return }
        self.clearPendingStart()
        self.message = "Finish or discard the previous workout, then try starting the run again."
      }
    } else {
      pendingStartTimer = nil
    }
  }

  func clearPendingStart() {
    pendingStartTimer?.cancel()
    pendingStartTimer = nil
    pendingStart = nil
    waitingToStart = false
  }

  /// Use the plan already on the Watch, including any updates received during permissions.
  func readyToStart(_ chosen: RunPlan) -> RunPlan? {
    let latest = WatchConnection.shared.snapshot
    let decision = RunStartCheck.decide(chosen: chosen, latest: latest)
    guard case .start(let run) = decision else {
      clearPendingStart()
      message = decision.refusal
      return nil
    }
    if let latest, latest.scope != run.scope {
      clearPendingStart()
      message = "Open byo.fitness on iPhone to load today's run."
      return nil
    }
    guard watchForeground else {
      queuePendingStart(run, waitingForSession: false)
      return nil
    }
    clearPendingStart()
    return run
  }

  func startPendingRun() {
    guard let pendingStart else { return }
    guard session == nil else {
      clearPendingStart()
      return
    }
    guard pendingStart.expiresAt > .now else {
      let wasWaitingForSession = waitingToStart
      clearPendingStart()
      message = wasWaitingForSession
        ? "Finish or discard the previous workout, then try starting the run again."
        : "Start the run on Apple Watch or try again on iPhone."
      return
    }
    guard watchForeground else { return }
    if coordinator.isBusy {
      if !waitingToStart {
        queuePendingStart(pendingStart.plan, waitingForSession: true, expiresAt: pendingStart.expiresAt)
      }
      return
    }
    let run = pendingStart.plan
    clearPendingStart()
    Task { await start(run) }
  }
}
