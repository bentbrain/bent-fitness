import XCTest

@testable import FitnessRunProgress

final class CueVoiceTests: XCTestCase {
  private func voice(_ id: String, _ language: String, _ quality: Int, excluded: Bool = false) -> CueVoice.Option {
    CueVoice.Option(identifier: id, language: language, quality: quality, excluded: excluded)
  }

  func testPrefersTheHighestQualityVoiceForTheLanguage() {
    let voices = [voice("karen", "en-AU", 1), voice("zoe", "en-US", 3), voice("lee", "en-AU", 2), voice("thomas", "fr-FR", 3)]
    XCTAssertEqual(CueVoice.pick(voices, language: "en-AU", fallback: "karen"), "zoe")
  }

  func testPrefersTheDevicesRegionAtTheSameQuality() {
    let voices = [voice("ava", "en-US", 3), voice("matilda", "en-AU", 3), voice("serena", "en-GB", 3)]
    XCTAssertEqual(CueVoice.pick(voices, language: "en-AU", fallback: nil), "matilda")
  }

  func testPrefersTheLanguagesDefaultVoiceAmongEquals() {
    let voices = [voice("gordon", "en-AU", 1), voice("karen", "en-AU", 1)]
    XCTAssertEqual(CueVoice.pick(voices, language: "en-AU", fallback: "karen"), "karen")
  }

  func testSkipsNoveltyAndPersonalVoices() {
    let voices = [voice("bells", "en-US", 3, excluded: true), voice("karen", "en-AU", 1)]
    XCTAssertEqual(CueVoice.pick(voices, language: "en-AU", fallback: "karen"), "karen")
  }

  func testExcludesNoveltyAndOlderSynthesizedVoicesByIdentifier() {
    XCTAssertTrue(CueVoice.excluded(identifier: "com.apple.speech.synthesis.voice.Bubbles"))
    XCTAssertTrue(CueVoice.excluded(identifier: "com.apple.speech.synthesis.voice.Fred"))
    XCTAssertTrue(CueVoice.excluded(identifier: "com.apple.eloquence.en-US.Eddy"))
    XCTAssertFalse(CueVoice.excluded(identifier: "com.apple.voice.compact.en-AU.Karen"))
    XCTAssertFalse(CueVoice.excluded(identifier: "com.apple.voice.premium.en-AU.Lee"))
  }

  func testReadsTheRegionOfATagWithExtensions() {
    let voices = [voice("karen", "en-AU", 2), voice("nora", "en-CA", 2)]
    XCTAssertEqual(CueVoice.pick(voices, language: "en-AU-u-ca-gregory", fallback: "karen"), "karen")
    XCTAssertEqual(CueVoice.pick(voices, language: "en-CA-u-ca-gregory", fallback: "karen"), "nora")
  }

  func testHongKongChineseUsesCantoneseVoices() {
    let voices = [voice("tingting", "zh-CN", 2), voice("meijia", "zh-TW", 1), voice("sinji", "yue-HK", 1)]
    XCTAssertEqual(CueVoice.pick(voices, language: "zh-HK", fallback: "sinji"), "sinji")
    // Both tags are Hong Kong voices, so Apple's default for the language breaks the tie.
    XCTAssertEqual(CueVoice.pick([voice("aasing", "zh-HK", 1)] + voices, language: "zh-HK", fallback: "sinji"), "sinji")
    XCTAssertEqual(CueVoice.pick(voices + [voice("aasing", "zh-HK", 1)], language: "zh-Hant-HK", fallback: "aasing"), "aasing")
    XCTAssertEqual(CueVoice.pick(voices, language: "zh-CN", fallback: nil), "tingting")
  }

  func testLeavesTheDefaultWhenNoVoiceSpeaksTheLanguage() {
    XCTAssertNil(CueVoice.pick([voice("thomas", "fr-FR", 3)], language: "en-AU", fallback: nil))
  }
}
