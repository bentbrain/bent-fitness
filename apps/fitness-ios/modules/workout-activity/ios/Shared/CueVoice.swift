import AVFAudio

/// The voice run cues speak in: the best quality voice installed for the
/// device's language. Premium and Enhanced voices are free downloads in
/// Settings › Accessibility › Read & Speak › Voices. Siri voices aren't
/// available to apps, so without a download cues use the language's default voice.
enum CueVoice {
  /// A voice as the choice sees it.
  struct Option: Equatable {
    let identifier: String
    /// A BCP 47 code such as en-AU.
    let language: String
    /// 1 default, 2 enhanced, 3 premium.
    let quality: Int
    /// Novelty and older synthesized voices, such as Bells or Fred, and Personal Voice are never chosen.
    let excluded: Bool
  }

  /// The voice for `language`, or nil to leave the utterance's default.
  static func best(for language: String = AVSpeechSynthesisVoice.currentLanguageCode()) -> AVSpeechSynthesisVoice? {
    let voices = AVSpeechSynthesisVoice.speechVoices()
    let options = voices.map { voice in
      Option(identifier: voice.identifier, language: voice.language, quality: quality(voice.quality), excluded: excluded(voice))
    }
    let fallback = AVSpeechSynthesisVoice(language: language)?.identifier
    guard let chosen = pick(options, language: language, fallback: fallback) else { return nil }
    return voices.first { $0.identifier == chosen }
  }

  /// The highest quality voice that speaks the device's language. A voice for
  /// the device's own region wins among voices of the same quality, then the
  /// language's default voice. Returns nil when no voice speaks the language.
  static func pick(_ options: [Option], language: String, fallback: String?) -> String? {
    let base = baseLanguage(language)
    let speaking = options.filter { !$0.excluded && baseLanguage($0.language) == base }
    let best = speaking.max { a, b in
      rank(a, language: language, fallback: fallback).lexicographicallyPrecedes(rank(b, language: language, fallback: fallback))
    }
    return best?.identifier
  }

  private static func rank(_ option: Option, language: String, fallback: String?) -> [Int] {
    [
      option.quality,
      option.language.caseInsensitiveCompare(language) == .orderedSame ? 1 : 0,
      option.identifier == fallback ? 1 : 0,
    ]
  }

  private static func baseLanguage(_ code: String) -> String {
    String(code.split(separator: "-").first ?? Substring(code)).lowercased()
  }

  /// Voice identifier prefixes of the novelty and older synthesized voices, such as
  /// Bells, Bubbles, Fred and Eddy. iOS 16 has no voice traits to mark them.
  static let excludedPrefixes = ["com.apple.speech.synthesis.voice.", "com.apple.eloquence."]

  static func excluded(identifier: String) -> Bool {
    excludedPrefixes.contains { identifier.hasPrefix($0) }
  }

  private static func excluded(_ voice: AVSpeechSynthesisVoice) -> Bool {
    if excluded(identifier: voice.identifier) { return true }
    guard #available(iOS 17.0, watchOS 10.0, macOS 14.0, *) else { return false }
    return voice.voiceTraits.contains(.isNoveltyVoice) || voice.voiceTraits.contains(.isPersonalVoice)
  }

  private static func quality(_ quality: AVSpeechSynthesisVoiceQuality) -> Int {
    switch quality {
    case .premium: 3
    case .enhanced: 2
    default: 1
    }
  }
}
