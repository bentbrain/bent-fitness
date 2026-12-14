import AVFAudio

/// Speaks run cues on Apple Watch, through headphones connected to it or its speaker.
/// Other audio lowers while a cue plays. Announcements play in full and in order;
/// pace feedback gives way to them.
@MainActor
final class RunSpeech: NSObject, AVSpeechSynthesizerDelegate {
  static let shared = RunSpeech()

  /// Seconds the speech synthesizer has to start before the next cue plays instead.
  private static let startTimeout = 3.0

  private let speech = AVSpeechSynthesizer()
  private let audio = AVAudioSession.sharedInstance()
  private var current: (utterance: AVSpeechUtterance, announcement: Bool)?
  private var currentStarted = false
  private var playGeneration = 0
  private var queued: [String] = []
  private var voice: (choice: AVSpeechSynthesisVoice?, chosenAt: Date)?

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

  func speak(_ text: String, announcement: Bool) {
    if let current {
      if current.announcement {
        if announcement { queued.append(text) }
        return
      }
      self.current = nil
      speech.stopSpeaking(at: .immediate)
    }
    play(text, announcement: announcement)
  }

  func cancel() {
    playGeneration += 1
    queued = []
    guard current != nil else { return }
    current = nil
    speech.stopSpeaking(at: .immediate)
    release()
  }

  private func play(_ text: String, announcement: Bool) {
    playGeneration += 1
    let generation = playGeneration
    do {
      // Mixing and ducking keeps music, audiobooks or podcasts playing under the cue.
      try audio.setCategory(.playback, mode: .voicePrompt, policy: .default, options: [.mixWithOthers, .duckOthers])
    } catch {
      current = nil
      queued = []
      return
    }
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = cueVoice()
    current = (utterance, announcement)
    currentStarted = false
    // Asynchronous activation lets watchOS route to paired AirPods Pro when connected
    // to the Watch, while falling back cleanly to the Watch speaker otherwise.
    audio.activate(options: []) { [weak self] activated, _ in
      Task { @MainActor in
        guard let self else { return }
        guard self.playGeneration == generation, self.current?.utterance === utterance else {
          if activated, self.current == nil { self.release() }
          return
        }
        guard activated else {
          self.current = nil
          if self.queued.isEmpty {
            self.release()
          } else {
            self.play(self.queued.removeFirst(), announcement: true)
          }
          return
        }
        self.speech.speak(utterance)
        Task { [weak self] in
          try? await Task.sleep(for: .seconds(Self.startTimeout))
          self?.startTimedOut(utterance)
        }
      }
    }
  }

  private func startTimedOut(_ utterance: AVSpeechUtterance) {
    guard let current, current.utterance === utterance, !currentStarted else { return }
    self.current = nil
    speech.stopSpeaking(at: .immediate)
    if queued.isEmpty {
      release()
    } else {
      play(queued.removeFirst(), announcement: true)
    }
  }

  @objc private func handleMediaReset() {
    Task { @MainActor in self.cancel() }
  }

  @objc private func handleInterruption(_ notification: Notification) {
    guard let typeRaw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: typeRaw),
      type == .began
    else { return }
    Task { @MainActor in self.cancel() }
  }

  /// The best installed voice for this Watch's language, checked again every 10 minutes.
  private func cueVoice() -> AVSpeechSynthesisVoice? {
    if let voice, Date().timeIntervalSince(voice.chosenAt) < 600 { return voice.choice }
    let choice = CueVoice.best()
    voice = (choice, Date())
    return choice
  }

  private func release() {
    try? audio.setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func ended(_ utterance: AVSpeechUtterance) {
    guard current?.utterance === utterance else { return }
    current = nil
    if queued.isEmpty {
      release()
    } else {
      play(queued.removeFirst(), announcement: true)
    }
  }

  private func didStart(_ utterance: AVSpeechUtterance) {
    guard current?.utterance === utterance else { return }
    currentStarted = true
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
