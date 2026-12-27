import AVFAudio
import OSLog
import UIKit

/// Speaks Watch run cues on this iPhone, mixing with whatever it is playing.
///
/// Each cue has one owner. The Watch first offers a cue, and this iPhone answers at
/// once whether it can play it: through headphones or other Bluetooth audio, or
/// through any output when the runner keeps the Watch silent. Only after the Watch
/// hands the cue over does this iPhone speak it, so a late or lost answer can't make
/// both devices speak. A handed-over cue goes back to the Watch only when it never
/// reached the speech synthesizer. Once submitted, it stays with this iPhone even if
/// it fails to play, because the synthesizer can't confirm it stayed silent. When the
/// Watch asks about a cue this iPhone can't account for, the answer is unknown and
/// the Watch stays quiet.
///
/// Announcements play in full and in order. Pace feedback gives way to them.
///
/// Cue handling and speech run on a dedicated high-priority serial queue rather than
/// the main thread, so a background launch of React Native never delays or expires
/// AirPods Pro announcements. Only `UIApplication` background task assertions hop to
/// the main thread.
final class RunVoice: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
  static let shared = RunVoice()

  private final class Cue {
    let text: String
    let announcement: Bool
    /// Plays through the speaker too, for a Watch that stays silent.
    let anyOutput: Bool
    let offeredAt: Date
    /// True once the cue reached the synthesizer here, false once it went back to the Watch.
    private(set) var result: Bool?
    private(set) var answeredAt: Date?
    private var waiters: [(Bool) -> Void] = []

    init(text: String, announcement: Bool, anyOutput: Bool, offeredAt: Date) {
      self.text = text
      self.announcement = announcement
      self.anyOutput = anyOutput
      self.offeredAt = offeredAt
    }

    /// Calls `waiter` with the result, now or once it is known.
    func wait(_ waiter: @escaping (Bool) -> Void) {
      if let result {
        waiter(result)
      } else {
        waiters.append(waiter)
      }
    }

    func answer(_ value: Bool) {
      guard result == nil else { return }
      result = value
      answeredAt = Date()
      for waiter in waiters { waiter(value) }
      waiters = []
    }
  }

  /// Seconds the speech synthesizer has to start before the next cue plays instead.
  /// A Premium voice can take a moment to load.
  private static let startTimeout = 3.0
  /// The oldest offer, in seconds, this iPhone accepts. The Watch stops waiting for
  /// an answer sooner and keeps the cue, so a late answer never makes both speak.
  static let offerMaxAge = 8.0
  /// Seconds this iPhone stays running after the Watch wakes it for the next cue.
  /// Kept under iOS's ~30s background task budget so each wake cleanly renews before expiry.
  private static let readySeconds = 25.0
  /// Seconds a run holds this iPhone ready after the Watch's last wake. The Watch
  /// sends none while the run is paused.
  static let runHoldSeconds = 600.0
  /// Seconds the hold lasts once the run ends.
  private static let finishHoldSeconds = 30.0
  /// Seconds the chosen voice is kept before checking for a newly downloaded one.
  private static let voiceLifetime = 600.0
  /// Seconds an offered cue waits for the Watch to hand it over.
  private static let offerLifetime = 10.0
  /// Seconds a settled cue's result stays available to the Watch.
  private static let resultLifetime = 60.0
  /// Short grace window before deactivating the audio session so back-to-back cues
  /// don't tear down and re-activate audio in the background.
  private static let releaseDelay = 0.4
  /// Retry delay if background audio activation fails transiently.
  private static let activateRetryDelay = 0.15
  /// Outputs a runner wears or chose for their own audio. iOS reports Bluetooth
  /// earbuds (including AirPods Pro via A2DP, LE or HFP) and wired headphones here.
  /// The built-in speaker, car audio and AirPlay play aloud, so cues go there only
  /// when the Watch stays silent.
  private static let headphonePorts: Set<AVAudioSession.Port> = [
    .headphones, .bluetoothA2DP, .bluetoothLE, .bluetoothHFP,
  ]

  /// All cue, speech and audio-session state is accessed exclusively on `queue`.
  private let queue = DispatchQueue(label: "build.bent.fitness.runVoice", qos: .userInteractive)
  private let speech = AVSpeechSynthesizer()
  private let audio = AVAudioSession.sharedInstance()
  private var offered: [String: Cue] = [:]
  private var handedOver: [String: Cue] = [:]
  private var current: (utterance: AVSpeechUtterance, cue: Cue)?
  private var retrying: Cue?
  private var currentStarted = false
  /// The latest cue an earlier Watch release sent while its halfway cue played.
  private var legacyFollowUp: (text: String, at: Double)?
  private var queued: [Cue] = []
  private var releaseWork: DispatchWorkItem?
  /// Plays silence while Apple Watch records a run. See `hold(for:)`.
  private var holdPlayer: AVAudioPlayer?
  /// Ends the hold. Nil while no run needs one.
  private var holdWork: DispatchWorkItem?
  private var retryWork: DispatchWorkItem?
  private var voice: (choice: AVSpeechSynthesisVoice?, chosenAt: Date)?
  private let log = Logger(subsystem: "build.bent.fitness", category: "runCues")

  // UIKit background tasks are accessed exclusively on the main actor.
  @MainActor private var backgroundTask = UIBackgroundTaskIdentifier.invalid
  @MainActor private var readyTask = UIBackgroundTaskIdentifier.invalid
  @MainActor private var readyWork: DispatchWorkItem?
  @MainActor private var readyUntil = Date.distantPast

  private override init() {
    super.init()
    speech.delegate = self
    speech.usesApplicationAudioSession = true
    NotificationCenter.default.addObserver(
      self, selector: #selector(handleMediaReset),
      name: AVAudioSession.mediaServicesWereResetNotification, object: audio
    )
    NotificationCenter.default.addObserver(
      self, selector: #selector(handleInterruption(_:)),
      name: AVAudioSession.interruptionNotification, object: audio
    )
  }

  /// Configures `.playback` without activating the session so iOS exposes AirPods Pro
  /// and other Bluetooth headphone routes accurately even after a cold background wake.
  static func prepareCategory() {
    let session = AVAudioSession.sharedInstance()
    guard session.category != .playback else { return }
    try? session.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers])
  }

  /// Whether headphones or other Bluetooth audio are connected. Safe to call off the main thread.
  static func headphonesConnected() -> Bool {
    prepareCategory()
    return AVAudioSession.sharedInstance().currentRoute.outputs.contains { headphonePorts.contains($0.portType) }
  }

  static func currentOutputPortsDescription() -> String {
    let ports = AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portType.rawValue)
    return ports.isEmpty ? "none" : ports.joined(separator: ",")
  }

  private var headphonesConnected: Bool { Self.headphonesConnected() }

  /// Keeps this iPhone running for `readySeconds`, so it answers the Watch's next
  /// cue at once instead of first resuming or launching in the background, and
  /// has the cue voice chosen before the cue arrives.
  func stayReady() {
    queue.async {
      Self.prepareCategory()
      _ = self.cueVoice()
    }
    Task { @MainActor in
      self.stayReadyOnMain()
    }
  }

  @MainActor
  private func stayReadyOnMain() {
    readyUntil = Date().addingTimeInterval(Self.readySeconds)
    if readyTask == .invalid {
      // UIKit calls this on the main thread and expects the task ended before it returns.
      readyTask = UIApplication.shared.beginBackgroundTask(withName: "Run cues ready") { [weak self] in
        MainActor.assumeIsolated { self?.endReadyOnMain() }
      }
    }
    readyWork?.cancel()
    let work = DispatchWorkItem { [weak self] in
      MainActor.assumeIsolated {
        guard let self, Date() >= self.readyUntil else { return }
        self.endReadyOnMain()
      }
    }
    readyWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.readySeconds, execute: work)
  }

  @MainActor
  private func endReadyOnMain() {
    readyWork?.cancel()
    readyWork = nil
    guard readyTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(readyTask)
    readyTask = .invalid
  }

  /// Keeps this iPhone running for `seconds`, so cues the Watch sends through the
  /// mirrored run arrive as they are sent. iOS suspends the app soon after the Watch's
  /// last message otherwise, and HealthKit then holds messages for minutes. The audio
  /// session stays active with silence that mixes with other audio and never ducks it.
  func hold(for seconds: Double) {
    queue.async {
      self.holdWork?.cancel()
      let work = DispatchWorkItem { [weak self] in self?.endHold() }
      self.holdWork = work
      self.queue.asyncAfter(deadline: .now() + seconds, execute: work)
      self.playHold()
    }
  }

  /// Shortens a hold once its run ends, with time left for the closing cue.
  func finishHold() {
    queue.async {
      guard self.holdWork != nil else { return }
      self.hold(for: Self.finishHoldSeconds)
    }
  }

  private func playHold() {
    // A cue keeps the session active itself, and `releaseAudioNow` starts the silence again after it.
    guard holdWork != nil, holdPlayer?.isPlaying != true, current == nil, retrying == nil else { return }
    do {
      try audio.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers])
      try audio.setActive(true)
      let player = try holdPlayer ?? AVAudioPlayer(data: Self.silence)
      player.numberOfLoops = -1
      holdPlayer = player
      if !player.play() { log.error("Couldn't keep iPhone ready for the run: the silence didn't start") }
    } catch {
      log.error("Couldn't keep iPhone ready for the run: \(error.localizedDescription, privacy: .public)")
    }
  }

  private func endHold() {
    holdWork?.cancel()
    holdWork = nil
    guard holdPlayer != nil else { return }
    if current == nil, retrying == nil { releaseAudioNow() }
    holdPlayer = nil
  }

  /// One second of silence as a WAV file: 8 kHz, mono, 16-bit.
  private static let silence: Data = {
    let samples = 8_000
    func bytes<Value: FixedWidthInteger>(_ value: Value) -> Data {
      withUnsafeBytes(of: value.littleEndian) { Data($0) }
    }
    var wav = Data("RIFF".utf8) + bytes(UInt32(36 + samples * 2)) + Data("WAVEfmt ".utf8)
    wav += bytes(UInt32(16)) + bytes(UInt16(1)) + bytes(UInt16(1))
    wav += bytes(UInt32(8_000)) + bytes(UInt32(16_000)) + bytes(UInt16(2)) + bytes(UInt16(16))
    wav += Data("data".utf8) + bytes(UInt32(samples * 2)) + Data(count: samples * 2)
    return wav
  }()

  private func beginCoachingTask() {
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        guard self.backgroundTask == .invalid else { return }
        self.backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Run coaching") { [weak self] in
          // iOS is ending background time: the Watch speaks what is still queued.
          self?.queue.async { self?.stopOnQueue(returning: true) }
        }
      }
    }
  }

  private func endCoachingTask() {
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        guard self.backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(self.backgroundTask)
        self.backgroundTask = .invalid
      }
    }
  }

  @objc private func handleMediaReset() {
    queue.async {
      // The reset invalidates the player too.
      self.holdPlayer = nil
      self.stopOnQueue(returning: true)
      Self.prepareCategory()
    }
  }

  @objc private func handleInterruption(_ notification: Notification) {
    guard let typeRaw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: typeRaw)
    else { return }
    queue.async {
      guard type == .began else {
        self.playHold()
        return
      }
      if self.current != nil || self.retrying != nil || !self.queued.isEmpty {
        self.stopOnQueue(returning: true)
      }
    }
  }

  /// The best installed voice for the device's language, checked again every `voiceLifetime` seconds.
  private func cueVoice() -> AVSpeechSynthesisVoice? {
    if let voice, Date().timeIntervalSince(voice.chosenAt) < Self.voiceLifetime { return voice.choice }
    let choice = CueVoice.best()
    voice = (choice, Date())
    return choice
  }

  private func registerOffer(
    id: String, text: String, at: Double, announcement: Bool, anyOutput: Bool, maxAge: Double = offerMaxAge
  ) -> Bool {
    let now = Date()
    // An expired offer keeps its known result, so a late hand-over or status request gets it.
    for (id, cue) in offered where now.timeIntervalSince(cue.offeredAt) >= Self.offerLifetime {
      offered[id] = nil
      cue.answer(false)
      handedOver[id] = cue
    }
    // Unsettled cues stay until they play or go back.
    handedOver = handedOver.filter { entry in
      entry.value.answeredAt.map { now.timeIntervalSince($0) < Self.resultLifetime } ?? true
    }
    guard now.timeIntervalSince1970 - at < maxAge, anyOutput || headphonesConnected else { return false }
    offered[id] = Cue(text: text, announcement: announcement, anyOutput: anyOutput, offeredAt: now)
    return true
  }

  /// Registers an offer the Watch Connectivity bridge already accepted. Runs on
  /// `queue` so React Native's main-thread launch can never delay or expire it.
  /// When it can't play here after all, its result is recorded as false, so a
  /// hand-over or status request sends the cue back to the Watch.
  func offerAccepted(id: String, text: String, at: Double, announcement: Bool, anyOutput: Bool) {
    queue.async {
      // The Watch sends each message over two routes, so the same offer can arrive twice.
      guard self.offered[id] == nil, self.handedOver[id] == nil else { return }
      guard !self.registerOffer(id: id, text: text, at: at, announcement: announcement, anyOutput: anyOutput) else {
        return
      }
      let cue = Cue(text: text, announcement: announcement, anyOutput: anyOutput, offeredAt: Date())
      cue.answer(false)
      self.handedOver[id] = cue
    }
  }

  /// Takes a cue the Watch has handed over. Answers true once it reaches the
  /// synthesizer, or when it is pace feedback that gives way to an announcement, and
  /// false when it can't play here, so the Watch speaks it.
  func handOver(id: String, spoken: @escaping (Bool) -> Void) {
    queue.async {
      self.handOverOnQueue(id: id, spoken: spoken)
    }
  }

  private func handOverOnQueue(id: String, spoken: @escaping (Bool) -> Void) {
    guard let cue = offered.removeValue(forKey: id) else {
      if let settled = handedOver[id] {
        settled.wait(spoken)
      } else {
        spoken(false)
      }
      return
    }
    // The result stays available, so a status request can recover a lost answer.
    handedOver[id] = cue
    cue.wait(spoken)
    guard Date().timeIntervalSince(cue.offeredAt) < Self.offerLifetime else {
      cue.answer(false)
      return
    }
    if let active = current?.cue ?? retrying {
      if active.announcement {
        if cue.announcement {
          queued.append(cue)
        } else {
          cue.answer(true)
        }
        return
      }
      // Pace feedback gives way.
      if current != nil {
        current = nil
        speech.stopSpeaking(at: .immediate)
      } else if let pendingRetry = retrying {
        retryWork?.cancel()
        retryWork = nil
        retrying = nil
        pendingRetry.answer(true)
      }
    }
    play(cue, allowRetry: true)
  }

  /// Answers what became of a cue whose hand-over answer the Watch didn't receive:
  /// true or false once known, or nil when this iPhone can't account for it, for
  /// example after it restarted. An offer still waiting goes back to the Watch for good,
  /// so a copy of it that arrives later by the other route can't play here.
  func status(id: String, spoken: @escaping (Bool?) -> Void) {
    queue.async {
      if let cue = self.handedOver[id] {
        cue.wait(spoken)
      } else if let cue = self.offered.removeValue(forKey: id) {
        cue.answer(false)
        self.handedOver[id] = cue
        spoken(false)
      } else {
        spoken(nil)
      }
    }
  }

  /// Plays a cue from a Watch release that sends it in one message and never speaks
  /// it itself, by that release's rules: cues play through any output within 8
  /// seconds of sending, a new cue replaces the one playing, and the halfway cue plays
  /// in full, followed by the latest cue sent while it played.
  func speakForEarlierWatch(text: String, at: Double, halfway: Bool) {
    queue.async {
      self.speakForEarlierWatchOnQueue(text: text, at: at, halfway: halfway)
    }
  }

  private func speakForEarlierWatchOnQueue(text: String, at: Double, halfway: Bool) {
    guard Date().timeIntervalSince1970 - at < 8 else { return }
    if let active = current?.cue ?? retrying, active.announcement {
      // Another halfway cue repeats the one playing.
      if !halfway { legacyFollowUp = (text, at) }
      return
    }
    let id = UUID().uuidString
    guard registerOffer(id: id, text: text, at: at, announcement: halfway, anyOutput: true, maxAge: 8) else { return }
    handOverOnQueue(id: id) { _ in }
  }

  /// Stops every cue. The Watch has turned voice off or paused, so none go back to it.
  func cancel() {
    queue.async {
      self.stopOnQueue(returning: false)
    }
  }

  /// Stops every cue. With `returning`, queued and retrying cues go back to the Watch.
  private func stopOnQueue(returning: Bool) {
    releaseWork?.cancel()
    releaseWork = nil
    retryWork?.cancel()
    retryWork = nil
    let pendingRetry = retrying
    retrying = nil
    // Settled, so a copy that arrives later by the other route can't play here.
    for (id, cue) in offered {
      cue.answer(false)
      handedOver[id] = cue
    }
    offered = [:]
    legacyFollowUp = nil
    let waiting = queued
    queued = []
    if current != nil {
      current = nil
      speech.stopSpeaking(at: .immediate)
    }
    pendingRetry?.answer(!returning)
    for cue in waiting { cue.answer(!returning) }
    releaseAudioNow()
  }

  private func play(_ cue: Cue, allowRetry: Bool) {
    releaseWork?.cancel()
    releaseWork = nil
    retryWork?.cancel()
    retryWork = nil
    retrying = nil
    do {
      // Ducking also mixes audio. Avoid interruptSpokenAudioAndMixWithOthers:
      // it pauses podcasts and audiobooks while a prompt is playing.
      try audio.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers, .duckOthers])
      try audio.setActive(true)
    } catch {
      if allowRetry {
        log.notice("Retrying cue audio activation after error: \(error.localizedDescription, privacy: .public)")
        retrying = cue
        let retry = DispatchWorkItem { [weak self] in
          guard let self, self.retrying === cue else { return }
          self.retryWork = nil
          self.retrying = nil
          guard Date().timeIntervalSince(cue.offeredAt) < Self.offerLifetime else {
            cue.answer(false)
            self.playNext()
            return
          }
          self.play(cue, allowRetry: false)
        }
        retryWork = retry
        queue.asyncAfter(deadline: .now() + Self.activateRetryDelay, execute: retry)
        return
      }
      log.error("Couldn't start cue audio: \(error.localizedDescription, privacy: .public)")
      cue.answer(false)
      playNext()
      return
    }
    // Headphones can disconnect while a cue waits, and activation can change the route.
    guard cue.anyOutput || headphonesConnected else {
      log.notice("Returned cue: no headphone route (\(Self.currentOutputPortsDescription(), privacy: .public))")
      cue.answer(false)
      playNext()
      return
    }
    beginCoachingTask()
    let utterance = AVSpeechUtterance(string: cue.text)
    utterance.voice = cueVoice()
    current = (utterance, cue)
    currentStarted = false
    speech.speak(utterance)
    cue.answer(true)
    queue.asyncAfter(deadline: .now() + Self.startTimeout) { [weak self] in
      self?.startTimedOut(utterance)
    }
  }

  /// Moves on from an utterance that hasn't started, so it doesn't hold up the queue.
  private func startTimedOut(_ utterance: AVSpeechUtterance) {
    guard let current, current.utterance === utterance, !currentStarted else { return }
    self.current = nil
    speech.stopSpeaking(at: .immediate)
    playNext()
  }

  private func playNext() {
    if !queued.isEmpty {
      play(queued.removeFirst(), allowRetry: true)
    } else if let followUp = legacyFollowUp {
      legacyFollowUp = nil
      releaseAudioNow()
      speakForEarlierWatchOnQueue(text: followUp.text, at: followUp.at, halfway: false)
    } else {
      scheduleReleaseAudio()
    }
  }

  private func scheduleReleaseAudio() {
    releaseWork?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self, self.current == nil, self.retrying == nil, self.queued.isEmpty else { return }
      self.releaseWork = nil
      self.releaseAudioNow()
    }
    releaseWork = work
    queue.asyncAfter(deadline: .now() + Self.releaseDelay, execute: work)
  }

  private func releaseAudioNow() {
    holdPlayer?.stop()
    // Keep `.playback` without `.duckOthers` so other audio unducks cleanly and
    // route detection stays accurate for the next cue.
    try? audio.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers])
    try? audio.setActive(false, options: .notifyOthersOnDeactivation)
    playHold()
    endCoachingTask()
  }

  private func didStart(_ utterance: AVSpeechUtterance) {
    guard let current, current.utterance === utterance else { return }
    currentStarted = true
  }

  private func ended(_ utterance: AVSpeechUtterance) {
    guard let current, current.utterance === utterance else { return }
    self.current = nil
    playNext()
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
    queue.async { self.didStart(utterance) }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    queue.async { self.ended(utterance) }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    queue.async { self.ended(utterance) }
  }
}
