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
/// During a run the Watch wakes this iPhone every 20 seconds, and it stays
/// running between wakes, so it answers cues straight away. Cues speak in the
/// best voice installed for the device's language (see `CueVoice`).
@MainActor
final class RunVoice: NSObject, AVSpeechSynthesizerDelegate {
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
  nonisolated static let offerMaxAge = 8.0
  /// Seconds this iPhone stays running after the Watch wakes it for the next cue.
  private static let readySeconds = 40.0
  /// Seconds the chosen voice is kept before checking for a newly downloaded one.
  private static let voiceLifetime = 600.0
  /// Seconds an offered cue waits for the Watch to hand it over.
  private static let offerLifetime = 10.0
  /// Seconds a settled cue's result stays available to the Watch.
  private static let resultLifetime = 60.0
  /// Outputs a runner wears or chose for their own audio. iOS reports Bluetooth
  /// earbuds and speakers alike, and cues follow the route the runner's audio uses.
  /// The built-in speaker, car audio and AirPlay play aloud, so cues go there only
  /// when the Watch stays silent.
  nonisolated private static let headphonePorts: Set<AVAudioSession.Port> = [
    .headphones, .bluetoothA2DP, .bluetoothLE, .bluetoothHFP,
  ]

  private let speech = AVSpeechSynthesizer()
  private let audio = AVAudioSession.sharedInstance()
  private var offered: [String: Cue] = [:]
  private var handedOver: [String: Cue] = [:]
  private var current: (utterance: AVSpeechUtterance, cue: Cue)?
  private var currentStarted = false
  /// The latest cue an earlier Watch release sent while its halfway cue played.
  private var legacyFollowUp: (text: String, at: Double)?
  private var queued: [Cue] = []
  private var backgroundTask = UIBackgroundTaskIdentifier.invalid
  private var readyTask = UIBackgroundTaskIdentifier.invalid
  private var readyUntil = Date.distantPast
  private var voice: (choice: AVSpeechSynthesisVoice?, chosenAt: Date)?
  private let log = Logger(subsystem: "build.bent.fitness", category: "runCues")

  private override init() {
    super.init()
    speech.delegate = self
    speech.usesApplicationAudioSession = true
  }

  /// Whether headphones or other Bluetooth audio are connected. Safe to call off the main thread.
  nonisolated static func headphonesConnected() -> Bool {
    AVAudioSession.sharedInstance().currentRoute.outputs.contains { headphonePorts.contains($0.portType) }
  }

  private var headphonesConnected: Bool { Self.headphonesConnected() }

  /// Keeps this iPhone running for `readySeconds`, so it answers the Watch's next
  /// cue at once instead of first resuming or launching in the background, and
  /// has the cue voice chosen before the cue arrives.
  func stayReady() {
    readyUntil = Date().addingTimeInterval(Self.readySeconds)
    _ = cueVoice()
    if readyTask == .invalid {
      // UIKit calls this on the main thread and expects the task ended before it returns.
      readyTask = UIApplication.shared.beginBackgroundTask(withName: "Run cues ready") { [weak self] in
        self?.endReady()
      }
    }
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(Self.readySeconds))
      guard let self, Date() >= self.readyUntil else { return }
      self.endReady()
    }
  }

  private func endReady() {
    guard readyTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(readyTask)
    readyTask = .invalid
  }

  /// The best installed voice for the device's language, checked again every `voiceLifetime` seconds.
  private func cueVoice() -> AVSpeechSynthesisVoice? {
    if let voice, Date().timeIntervalSince(voice.chosenAt) < Self.voiceLifetime { return voice.choice }
    let choice = CueVoice.best()
    voice = (choice, Date())
    return choice
  }

  /// Answers whether this iPhone can play a cue sent at `at`, no more than `maxAge`
  /// seconds ago. The Watch keeps the cue unless it then hands it over with `handOver`.
  func offer(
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

  /// Registers an offer the Watch Connectivity bridge already accepted off the main
  /// thread. When it can't play here after all, its result is recorded as false, so
  /// a hand-over, or a status request after a lost hand-over answer, sends the cue
  /// back to the Watch.
  func offerAccepted(id: String, text: String, at: Double, announcement: Bool, anyOutput: Bool) {
    guard !offer(id: id, text: text, at: at, announcement: announcement, anyOutput: anyOutput) else { return }
    let cue = Cue(text: text, announcement: announcement, anyOutput: anyOutput, offeredAt: Date())
    cue.answer(false)
    handedOver[id] = cue
  }

  /// Takes a cue the Watch has handed over. Answers true once it reaches the
  /// synthesizer, or when it is pace feedback that gives way to an announcement, and
  /// false when it can't play here, so the Watch speaks it.
  func handOver(id: String, spoken: @escaping (Bool) -> Void) {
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
    if let current {
      if current.cue.announcement {
        if cue.announcement {
          queued.append(cue)
        } else {
          cue.answer(true)
        }
        return
      }
      // Pace feedback gives way. It already reached the synthesizer.
      self.current = nil
      speech.stopSpeaking(at: .immediate)
    }
    play(cue)
  }

  /// Answers what became of a cue whose hand-over answer the Watch didn't receive:
  /// true or false once known, or nil when this iPhone can't account for it, for
  /// example after it restarted. An offer still waiting can't be handed over afterwards.
  func status(id: String, spoken: @escaping (Bool?) -> Void) {
    if let cue = handedOver[id] {
      cue.wait(spoken)
    } else if offered.removeValue(forKey: id) != nil {
      spoken(false)
    } else {
      spoken(nil)
    }
  }

  /// Plays a cue from a Watch release that sends it in one message and never speaks
  /// it itself, by that release's rules: cues play through any output within 8
  /// seconds of sending, a new cue replaces the one playing, and the halfway cue plays
  /// in full, followed by the latest cue sent while it played.
  func speakForEarlierWatch(text: String, at: Double, halfway: Bool) {
    guard Date().timeIntervalSince1970 - at < 8 else { return }
    if let current, current.cue.announcement {
      // Another halfway cue repeats the one playing.
      if !halfway { legacyFollowUp = (text, at) }
      return
    }
    let id = UUID().uuidString
    guard offer(id: id, text: text, at: at, announcement: halfway, anyOutput: true, maxAge: 8) else { return }
    handOver(id: id) { _ in }
  }

  /// Stops every cue. The Watch has turned voice off or paused, so none go back to it.
  func cancel() {
    stop(returning: false)
  }

  /// Stops every cue. With `returning`, queued cues go back to the Watch.
  private func stop(returning: Bool) {
    offered = [:]
    legacyFollowUp = nil
    let waiting = queued
    queued = []
    if current != nil {
      current = nil
      speech.stopSpeaking(at: .immediate)
    }
    for cue in waiting { cue.answer(!returning) }
    releaseAudio()
  }

  private func play(_ cue: Cue) {
    do {
      // Ducking also mixes audio. Avoid interruptSpokenAudioAndMixWithOthers:
      // it pauses podcasts and audiobooks while a prompt is playing.
      try audio.setCategory(.playback, mode: .voicePrompt, options: [.mixWithOthers, .duckOthers])
      try audio.setActive(true)
    } catch {
      log.error("Couldn't start cue audio: \(error.localizedDescription, privacy: .public)")
      cue.answer(false)
      playNext()
      return
    }
    // Headphones can disconnect while a cue waits, and activation can change the route.
    guard cue.anyOutput || headphonesConnected else {
      cue.answer(false)
      playNext()
      return
    }
    if backgroundTask == .invalid {
      backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Run coaching") { [weak self] in
        // iOS is ending background time: the Watch speaks what is still queued.
        Task { @MainActor in self?.stop(returning: true) }
      }
    }
    let utterance = AVSpeechUtterance(string: cue.text)
    utterance.voice = cueVoice()
    current = (utterance, cue)
    currentStarted = false
    speech.speak(utterance)
    cue.answer(true)
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(Self.startTimeout))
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
      play(queued.removeFirst())
    } else if let followUp = legacyFollowUp {
      legacyFollowUp = nil
      releaseAudio()
      speakForEarlierWatch(text: followUp.text, at: followUp.at, halfway: false)
    } else {
      releaseAudio()
    }
  }

  private func releaseAudio() {
    try? audio.setActive(false, options: .notifyOthersOnDeactivation)
    if backgroundTask != .invalid {
      UIApplication.shared.endBackgroundTask(backgroundTask)
      backgroundTask = .invalid
    }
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

  nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
    Task { @MainActor in didStart(utterance) }
  }

  nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    Task { @MainActor in ended(utterance) }
  }

  nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    Task { @MainActor in ended(utterance) }
  }
}
