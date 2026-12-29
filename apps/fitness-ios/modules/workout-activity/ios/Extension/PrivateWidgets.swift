import SwiftUI
import WidgetKit

// The Today widget's cards where iOS hides private content.

/// The Small widget where iOS hides private content, such as on the Lock
/// Screen of a locked iPhone: the same card every day, with the day label's
/// place in volt and grey marks in fixed sizes where the ring, calories,
/// protein and next session go.
struct PrivateSmall: View {
  let ink: TodayInk
  var showsFood = true

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      PlaceholderBar(width: 40, colour: ink.volt).widgetAccentable()
      Spacer(minLength: 6)
      if showsFood {
        HStack(alignment: .center, spacing: 8) {
          Circle().inset(by: 4).stroke(ink.track, lineWidth: 8).frame(width: 48, height: 48)
          VStack(alignment: .leading, spacing: 8) {
            ForEach(0..<2, id: \.self) { _ in
              VStack(alignment: .leading, spacing: 4) {
                PlaceholderBar(width: 52, colour: ink.track)
                Capsule().fill(ink.track).frame(height: 5)
              }
            }
          }
        }
      } else {
        Circle().inset(by: 5).stroke(ink.track, lineWidth: 10).frame(width: 60, height: 60)
      }
      Spacer(minLength: 6)
      VStack(alignment: .leading, spacing: 4) {
        PlaceholderBar(width: 84, height: 18, colour: ink.track)
        PlaceholderBar(width: 56, colour: ink.track)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(TodayEntry.Content.privateLabel(food: showsFood))
  }
}

/// The Medium widget where iOS hides private content: the same card every
/// day, with the day label's place in volt, two grey session rows with empty
/// circles, and the Food rings' tracks with grey amounts.
struct PrivateMedium: View {
  let ink: TodayInk
  var showsFood = true

  var body: some View {
    HStack(alignment: .center, spacing: 14) {
      VStack(alignment: .leading, spacing: 0) {
        PlaceholderBar(width: 96, colour: ink.volt).widgetAccentable()
        Spacer(minLength: 8)
        VStack(alignment: .leading, spacing: 10) {
          ForEach(0..<2, id: \.self) { _ in
            HStack(alignment: .center, spacing: 8) {
              VStack(alignment: .leading, spacing: 1) {
                PlaceholderBar(width: 96, height: 18, colour: ink.track)
                PlaceholderBar(width: 72, colour: ink.track)
              }
              Spacer(minLength: 4)
              StatusCircle(state: .planned, size: 18, surface: FitnessPalette.ink, tint: ink.track, hidden: true)
            }
          }
        }
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      if showsFood {
        VStack(alignment: .center, spacing: 7) {
          FoodRingTracks(ink: ink, size: 94)
          VStack(alignment: .leading, spacing: 3) {
            ForEach(0..<2, id: \.self) { _ in
              HStack(alignment: .center, spacing: 5) {
                Capsule().fill(ink.track).frame(width: 10, height: 4)
                PlaceholderBar(width: 64, height: 15, colour: ink.track)
              }
            }
          }
        }
        .fixedSize(horizontal: true, vertical: false)
        .frame(maxHeight: .infinity)
      } else {
        Circle().inset(by: 7.5).stroke(ink.track, lineWidth: 15).frame(width: 94, height: 94)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(TodayEntry.Content.privateLabel(food: showsFood))
  }
}

/// A rounded bar standing in for a line of text, centred in the line's height.
struct PlaceholderBar: View {
  let width: CGFloat
  var height: CGFloat = 13
  let colour: Color

  var body: some View {
    Capsule().fill(colour).frame(width: width, height: 7).frame(height: height)
  }
}
