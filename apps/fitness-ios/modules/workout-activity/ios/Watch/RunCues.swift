import WatchKit

extension RunWorkout {
  var step: RunPlan.Step? {
    guard let steps = plan?.run.steps, steps.indices.contains(progress.index) else { return nil }
    return steps[progress.index]
  }

  /// The distance left in the run, which places the halfway cue.
  var halfwayMetresLeft: Double? {
    guard let halfway else { return nil }
    let estimate = halfway.goalMetres == nil
      ? plan.flatMap { progress.metresLeft($0.run.steps, seconds: seconds, metres: metres) } : nil
    return halfway.metresLeft(at: metres, estimate: estimate)
  }

  var followingStep: RunPlan.Step? {
    guard let steps = plan?.run.steps, steps.indices.contains(progress.index + 1) else { return nil }
    return steps[progress.index + 1]
  }

  /// Seconds left in the current step: its elapsed time, or for a distance step a
  /// projection from the runner's pace.
  func secondsLeft(in step: RunPlan.Step) -> Double {
    let covered = progress.covered(seconds: seconds, metres: metres)
    return RunStepCountdown.secondsLeft(
      step, remaining: progress.remaining(step, seconds: seconds, metres: metres),
      stepSeconds: covered.seconds, stepMetres: covered.metres,
      recentPace: splits.secondsToCover(RunSplits.splitMetres, seconds: seconds, metres: metres))
  }

  /// The next step while the current one is in its final seconds, when the next
  /// step is announced.
  var upcomingStep: RunPlan.Step? {
    guard let step, let next = followingStep else { return nil }
    let left = secondsLeft(in: step)
    let elapsed = progress.covered(seconds: seconds, metres: metres).seconds
    guard let lead = RunStepCountdown.announcementLead(elapsed: elapsed, secondsLeft: left), left <= lead else {
      return nil
    }
    return next
  }

  func announceStep(haptic: WKHapticType = .notification) {
    guard let step else { return }
    instruction(step.instruction, haptic: haptic)
  }

  func announceNextStep() {
    guard let followingStep else { return }
    instruction("Next: " + followingStep.instruction)
    if voice { countdown.spokeNextStep() }
  }

  /// The countdown's haptic before each step change: the strong notification tap,
  /// which a runner feels through a moving arm.
  static let countdownHaptic = WKHapticType.notification

  /// Plays a cue's haptic. Cues that land together share the first one's haptic,
  /// since starting a second haptic cuts the first one short. The step change's
  /// `.start` always plays, and a countdown tap always follows the one before it:
  /// the countdown can tap less than a second apart when a distance step's projection shifts.
  func tap(_ haptic: WKHapticType, countdown: Bool = false) {
    let now = ProcessInfo.processInfo.systemUptime
    let followsCountdown = countdown && lastCueWasCountdown
    guard haptic == .start || followsCountdown || now - lastCueHaptic >= 0.75 else { return }
    lastCueHaptic = now
    lastCueWasCountdown = countdown
    WKInterfaceDevice.current().play(haptic)
  }

  /// Cues a step change with the change haptic. A step announced before the change is only felt.
  func cueStepChange(announcedEarly: Bool) {
    if step == nil {
      instruction("Run steps complete.", haptic: .start)
    } else if announcedEarly {
      tap(.start)
    } else {
      announceStep(haptic: .start)
    }
  }

  /// Plays the countdown cues for the current step's latest sample.
  func playCountdown(_ step: RunPlan.Step) {
    let events = countdown.update(
      index: progress.index, elapsed: progress.covered(seconds: seconds, metres: metres).seconds,
      secondsLeft: secondsLeft(in: step), hasNext: followingStep != nil, at: seconds)
    for event in events {
      switch event {
      case .announceNext: announceNextStep()
      case .tap: tap(Self.countdownHaptic, countdown: true)
      }
    }
  }

  /// Seconds until the next spoken step cue, for kilometre splits to wait for.
  func stepCueIn() -> Double? {
    guard let step else { return nil }
    return countdown.stepCueIn(
      index: progress.index, elapsed: progress.covered(seconds: seconds, metres: metres).seconds,
      secondsLeft: secondsLeft(in: step), hasNext: followingStep != nil)
  }

  /// Announces a kilometre split that no planned cue will carry. Splits wait through
  /// a step's final seconds.
  func updateSplits() {
    let plannedCueIn = splits.plannedCueIn(
      stepCueIn: stepCueIn(), halfway: halfway, halfwayMetresLeft: halfwayMetresLeft,
      seconds: seconds, metres: metres)
    guard let split = splits.update(
      seconds: seconds, metres: metres, plannedCueIn: plannedCueIn, holding: holdsCuesForStepChange) else { return }
    announce(split.announcement)
    saveCheckpoint()
  }

  /// True in a step's final seconds, when kilometre splits wait for the change.
  var holdsCuesForStepChange: Bool {
    guard let step else { return false }
    return RunStepCountdown.holdsOtherCues(secondsLeft: secondsLeft(in: step))
  }

  /// Speaks a planned cue, followed by a kilometre split that falls close to it.
  func instruction(_ text: String, haptic: WKHapticType = .notification) {
    var announcement = text
    if let split = splits.combine(seconds: seconds, metres: metres) {
      announcement += " " + split.announcement
      saveCheckpoint()
    }
    announce(announcement, haptic: haptic)
  }

  func announce(_ text: String, haptic: WKHapticType = .notification) {
    lastInstructionSeconds = seconds
    tap(haptic)
    if voice { countdown.spoke(text, at: seconds) }
    say(text, announcement: true)
  }

  /// Speaks through headphones connected to iPhone when it can, and otherwise on this Watch.
  /// When the runner keeps this Watch silent, iPhone speaks through any output and
  /// a cue it can't play is only felt as the tap. A `final` cue ends the run, so it
  /// plays even when the run was paused.
  func say(_ text: String, announcement: Bool = false, final: Bool = false) {
    guard voice else { return }
    let speaksOnWatch = plan?.speaksOnWatch ?? true
    guard let scope = plan?.voiceScope else {
      if speaksOnWatch { RunSpeech.shared.speak(text, announcement: announcement) }
      return
    }
    // A late answer belongs to the run that sent the cue, not one started since.
    let run = cueRun
    WatchConnection.shared.runCue(
      text, scope: scope, announcement: announcement, anyOutput: !speaksOnWatch
    ) { [weak self] handled in
      guard !handled, speaksOnWatch, let self, self.cueRun == run, self.voice, final || !self.paused else { return }
      RunSpeech.shared.speak(text, announcement: announcement)
    }
  }

  /// Seconds between wakes that keep iPhone ready to speak cues.
  static let phoneWakeSeconds = 20.0

  /// Wakes iPhone every `phoneWakeSeconds` while a run with Voice on records,
  /// so iPhone answers the next cue straight away and it plays in the runner's
  /// headphones rather than on this Watch. Pass `force: true` when starting a run
  /// so iPhone wakes before the first step announcement.
  /// The run is mirrored to iPhone for as long, so cues reach it with the wrist down.
  func keepPhoneReady(force: Bool = false) {
    guard voice, let scope = plan?.voiceScope else { return }
    if let session {
      RunMirror.shared.keep(session) { [weak self] in self?.keepPhoneReady(force: true) }
    }
    let now = ProcessInfo.processInfo.systemUptime
    guard force || now - lastPhoneWake >= Self.phoneWakeSeconds else { return }
    if WatchConnection.shared.wakeForCues(scope: scope) { lastPhoneWake = now }
  }

  /// Asks a runner who stopped moving whether the run is finished, also while it's paused.
  func checkIdle() {
    guard !saving else { return }
    let date = Date()
    if !paused { idle.record(at: date, metres: metres) }
    // The switch in Settings on iPhone covers runs too.
    let wanted = WatchConnection.shared.snapshot?.finishReminders != false
    if wanted, idle.takeReminder(at: date, stepsLeft: step != nil, paused: paused) {
      saveCheckpoint()
      announce("Finished your run? You can end it on your Watch.")
    }
    showQuestion()
  }

  private func showQuestion() {
    let next = idle.asking ? idle.stop : nil
    if next != askedStop { askedStop = next }
  }

  /// When the runner last moved, once that is long enough ago to offer as the end.
  var earlierEnd: RunIdle.Stop? { idle.earlierEnd(at: .now) }

  func keepRunning() {
    idle.keepRunning()
    showQuestion()
    saveCheckpoint()
  }

  func cancelCue() {
    countdown.speechStopped()
    RunSpeech.shared.cancel()
    guard let scope = plan?.voiceScope else { return }
    WatchConnection.shared.cancelRunCues(scope: scope)
  }

  func showSaveResult(
    segmentsSaved: Bool, routeResult: RunRoute.SaveResult, waitingSplits: [RunSplits.Split] = []
  ) {
    var details = ["Run saved to Apple Health."]
    if !segmentsSaved { details.append("Run steps could not be saved.") }
    details.append(routeSaveMessage(routeResult))
    report(details.joined(separator: " "))
    let fullySaved = segmentsSaved && routeResult == .saved
    WKInterfaceDevice.current().play(fullySaved ? .success : .notification)
    let summary = fullySaved ? "Run complete." : "Run saved. Check your Watch for details."
    // Kilometres still waiting for a planned cue follow the summary.
    say(([summary] + waitingSplits.map(\.announcement)).joined(separator: " "), announcement: true, final: true)
  }

  func routeSaveMessage(_ result: RunRoute.SaveResult) -> String {
    switch result {
    case .saved: "GPS route saved."
    case .partial: "GPS route saved. Some locations may be missing."
    case .notRecorded: "No GPS route was recorded."
    case .failed: "The GPS route could not be saved."
    }
  }
}
