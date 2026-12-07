import AVFAudio

/// Speaks run cues on Apple Watch, through headphones connected to it or its speaker.
/// Other audio lowers while a cue plays. Announcements play in full and in order;
/// pace feedback gives way to them.
@MainActor
final class RunSpeech: NSObject, AVSpeechSynthesizerDelegate {
  static let shared = RunSpeech()

  private let speech = AVSpeechSynthesizer()
  private let audio = AVAudioSession.sharedInstance()
  private var current: (utterance: AVSpeechUtterance, announcement: Bool)?
  private var queued: [String] = []
  private var voice: (choice: AVSpeechSynthesisVoice?, chosenAt: Date)?

  private override init() {
    super.init()
    speech.delegate = self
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
    queued = []
    guard current != nil else { return }
    current = nil
    speech.stopSpeaking(at: .immediate)
    release()
  }

  private func play(_ text: String, announcement: Bool) {
    do {
      // Ducking keeps an audiobook or podcast playing quietly under the cue.
      try audio.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
      try audio.setActive(true)
    } catch {
      current = nil
      queued = []
      return
    }
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = cueVoice()
    current = (utterance, announcement)
    speech.speak(utterance)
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

  nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    Task { @MainActor in ended(utterance) }
  }

  nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    Task { @MainActor in ended(utterance) }
  }
}
