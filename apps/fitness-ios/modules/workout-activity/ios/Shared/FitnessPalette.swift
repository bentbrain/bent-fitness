import SwiftUI
#if os(iOS)
import UIKit
#endif

/// The app's colour tokens from global.css for the widgets, the Live
/// Activity and the Apple Watch app. Each value names its token, and
/// tests/swift-colours.test.ts checks it against global.css. Other Swift
/// files in this module take their colours from here.
enum FitnessPalette {
  static let primaryLight = rgb(0x10151A) // light --color-primary
  static let primaryDark = rgb(0x50E7F5) // dark --color-primary
  static let doneLight = rgb(0x15803D) // light --color-done
  static let doneDark = rgb(0x30D158) // dark --color-done
  static let missedLight = rgb(0xD9480F) // light --color-missed
  static let missedDark = rgb(0xFF8A4C) // dark --color-missed
  static let cardLight = rgb(0xFFFFFF) // light --color-card
  static let cardDark = rgb(0x192228) // dark --color-card
  static let trackLight = rgb(0xDBE5E9) // light --color-border
  static let trackDark = rgb(0x2A3942) // dark --color-meter-track
  static let mutedLight = rgb(0x55656F) // light --color-foreground-muted
  static let mutedDark = rgb(0xA7B6BD) // dark --color-foreground-muted
  static let screenLight = rgb(0xF4F9FA) // light --color-screen
  static let screenDark = rgb(0x10151A) // dark --color-screen
  static let volt = rgb(0x50E7F5) // light --color-volt
  static let voltForeground = rgb(0x10151A) // light --color-volt-foreground
  // Session colours (logbook-v2): one per session kind, shown as colour only.
  static let sessionALight = rgb(0x2B4FF0) // light --color-session-a
  static let sessionADark = rgb(0x7F96FF) // dark --color-session-a
  static let sessionBLight = rgb(0xD0237A) // light --color-session-b
  static let sessionBDark = rgb(0xFF70AE) // dark --color-session-b
  static let sessionCLight = rgb(0x7A3FF0) // light --color-session-c
  static let sessionCDark = rgb(0xB59BFF) // dark --color-session-c
  static let sessionRunLight = rgb(0x0B7FA6) // light --color-session-run
  static let sessionRunDark = rgb(0x3DD0F0) // dark --color-session-run
  static let sessionOtherLight = rgb(0x5A6270) // light --color-session-other
  static let sessionOtherDark = rgb(0xA4ACB9) // dark --color-session-other
  // The Today widget's ink card, the same in light and dark mode.
  static let ink = rgb(0x10151A) // light --color-ink
  static let inkForeground = rgb(0xF4F9FA) // light --color-ink-foreground
  static let inkMuted = rgb(0xA7B6BD) // light --color-ink-muted
  // The Food rings on the ink card, in the dark theme's colours, as channels
  // for FoodRingLaps. Each lap fades from the ink toward its colour.
  static let inkRingFade = hex(0x10151A) // light --color-ink
  static let kcalDark = hex(0x38BDF8) // dark --color-kcal
  static let kcalOverDark = hex(0xFB7185) // dark --color-kcal-over
  static let proteinDark = hex(0x30D183) // dark --color-protein
  static let proteinReachedDark = hex(0x30D158) // dark --color-protein-reached
  // The Food widget's rings for the other nutrients.
  static let carbsDark = hex(0xB59BFF) // dark --color-session-c
  static let fatDark = hex(0xF5B83D) // dark --color-pending
  static let fibreDark = hex(0xFF70AE) // dark --color-session-b
  static let nutrientOverDark = hex(0xFF8A4C) // dark --color-missed
  // The Apple Watch app is always dark.
  static let foregroundDark = rgb(0xF4F9FA) // dark --color-foreground
  static let cardAltDark = rgb(0x202C34) // dark --color-card-alt
  static let borderStrongDark = rgb(0x3B4E58) // dark --color-border-strong
  static let pendingDark = rgb(0xF5B83D) // dark --color-pending
  static let dangerDark = rgb(0xFF6B6B) // dark --color-danger
  static let runFastDark = rgb(0xFF5C5C) // dark --color-run-fast

  /// watchOS draws apps on black.
  static let watchBackground = Color.black

  /// The heart beside a live heart rate, in Apple Health's red.
  static let heart = Color.red

  static func primary(_ scheme: ColorScheme) -> Color { scheme == .dark ? primaryDark : primaryLight }
  static func done(_ scheme: ColorScheme) -> Color { scheme == .dark ? doneDark : doneLight }
  static func missed(_ scheme: ColorScheme) -> Color { scheme == .dark ? missedDark : missedLight }
  static func card(_ scheme: ColorScheme) -> Color { scheme == .dark ? cardDark : cardLight }
  static func track(_ scheme: ColorScheme) -> Color { scheme == .dark ? trackDark : trackLight }
  static func muted(_ scheme: ColorScheme) -> Color { scheme == .dark ? mutedDark : mutedLight }
  static func screen(_ scheme: ColorScheme) -> Color { scheme == .dark ? screenDark : screenLight }

  #if os(iOS)
  /// The card colour that follows the system appearance, for backgrounds
  /// set where the view can't read its colour scheme, such as a Live Activity's.
  static let cardAdaptive = Color(uiColor: UIColor { traits in
    UIColor(traits.userInterfaceStyle == .dark ? cardDark : cardLight)
  })
  #endif

  /// A session's colour in the light or dark theme.
  static func session(_ kind: SessionKind, _ scheme: ColorScheme) -> Color {
    let dark = scheme == .dark
    switch kind {
    case .a: return dark ? sessionADark : sessionALight
    case .b: return dark ? sessionBDark : sessionBLight
    case .c: return dark ? sessionCDark : sessionCLight
    case .run: return dark ? sessionRunDark : sessionRunLight
    case .other: return dark ? sessionOtherDark : sessionOtherLight
    }
  }

  /// A status circle's colour: muted, emphasis, done or missed, by state (logbook-v2 colour rule).
  static func status(_ state: PlanState, _ scheme: ColorScheme) -> Color {
    switch state.tone {
    case .muted: return muted(scheme)
    case .emphasis: return primary(scheme)
    case .done: return done(scheme)
    case .missed: return missed(scheme)
    }
  }

  /// A Food ring colour from FoodRingLaps.
  static func colour(_ channels: RingRGB) -> Color {
    Color(red: channels.red, green: channels.green, blue: channels.blue)
  }

  private static func hex(_ value: UInt32) -> RingRGB { RingRGB(hex: value) }

  private static func rgb(_ hex: UInt32) -> Color {
    Color(
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255
    )
  }
}
