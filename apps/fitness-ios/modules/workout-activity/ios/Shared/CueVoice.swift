import AVFAudio
import Foundation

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
    let device = Tag(language)
    let speaking = options.filter { !$0.excluded && Tag($0.language).spoken == device.spoken }
    let ranked = speaking.map { option in
      (option, [
        option.quality,
        device.region != nil && Tag(option.language).region == device.region ? 1 : 0,
        option.identifier == fallback ? 1 : 0,
      ])
    }
    return ranked.max { $0.1.lexicographicallyPrecedes($1.1) }?.0.identifier
  }

  /// A language tag's spoken language and region, as Foundation parses them.
  /// Hong Kong Chinese is Cantonese, which voices tag as yue-HK, so zh-HK and
  /// yue match each other and not Mandarin.
  private struct Tag {
    let spoken: String
    let region: String?

    init(_ code: String) {
      let language = Locale.Language(identifier: code)
      let base = language.languageCode?.identifier.lowercased() ?? code.lowercased()
      region = language.region?.identifier.lowercased()
      spoken = base == "zh" && region == "hk" ? "yue" : base
    }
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
