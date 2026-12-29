import SwiftUI
import WidgetKit

/// The day's food as rings on the Home Screen and the Lock Screen, for the
/// nutrients chosen in Edit Widget. It opens the Food tab at the day.
struct FoodWidget: Widget {
  var body: some WidgetConfiguration {
    configuration
      .configurationDisplayName("Food")
      .description("Rings for calories, protein and the nutrients you track.")
      .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular])
  }

  private var configuration: some WidgetConfiguration {
    let kind = "FoodWidget"
    if #available(iOS 17.0, *) {
      return AppIntentConfiguration(
        kind: kind, intent: FoodWidgetIntent.self, provider: ChosenProvider(standard: FoodChoice())
      ) { entry in
        FoodWidgetView(content: entry.today.content, choice: entry.choice)
      }
    } else {
      return StaticConfiguration(kind: kind, provider: StandardProvider(choice: FoodChoice())) { entry in
        FoodWidgetView(content: entry.today.content, choice: entry.choice)
      }
    }
  }
}

/// The widget for its family. Where iOS hides private content, the rings
/// draw empty and the names and amounts turn into grey bars.
struct FoodWidgetView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.redactionReasons) private var redaction
  let content: TodayEntry.Content
  let choice: FoodChoice

  var body: some View {
    let ink = TodayInk(fullColor: renderingMode == .fullColor)
    let hidden = redaction.contains(.privacy)
    let readings = content.readings(choice.nutrients)
    let link = content.link(\.food)
    switch family {
    case .accessoryRectangular:
      FoodRectangular(readings: readings, message: content.foodMessage, ink: ink, hidden: hidden)
        .privacySensitive(content.showsAccount)
        .todayBackground(Color.clear, padded: false)
        .widgetURL(link)
    case .accessoryCircular:
      FoodCircular(readings: readings, message: content.foodMessage, ink: ink, hidden: hidden)
        .privacySensitive(content.showsAccount)
        .todayBackground(Color.clear, padded: false)
        .widgetURL(link)
    default:
      card(readings, ink: ink, hidden: hidden)
        .privacySensitive(content.showsAccount)
        .todayCard()
        // A card hiding private content opens the app without a dated link.
        .widgetURL(hidden ? nil : link)
    }
  }

  @ViewBuilder private func card(_ readings: [FoodReading], ink: TodayInk, hidden: Bool) -> some View {
    if case .day(let day) = content, !readings.isEmpty {
      Group {
        if family == .systemMedium {
          FoodMedium(day: day.shortLabel, readings: readings, style: choice.style, ink: ink, hidden: hidden)
        } else {
          FoodSmall(readings: readings, style: choice.style, ink: ink, hidden: hidden)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      // Larger text would squeeze the rings out of the card.
      .dynamicTypeSize(...DynamicTypeSize.xLarge)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(hidden ? "Today's food is hidden." : "\(day.spokenDate). \(readings.spoken)")
    } else {
      MessageView(message: content.foodMessage, ink: ink)
    }
  }
}

// MARK: - Families

/// The rings alone in one dial, or up to four rings with their amounts.
struct FoodSmall: View {
  let readings: [FoodReading]
  let style: FoodStyle
  let ink: TodayInk
  var hidden = false

  var body: some View {
    switch style {
    case .dial:
      FoodDial(readings: readings, ink: ink, hidden: hidden)
    case .rings:
      let shown = Array(readings.prefix(4))
      // Two in a row, so three or four take two rows.
      VStack(spacing: 6) {
        ForEach(Array(stride(from: 0, to: shown.count, by: 2)), id: \.self) { start in
          HStack(spacing: 8) {
            ForEach(shown[start..<min(start + 2, shown.count)], id: \.nutrient) { reading in
              FoodCell(reading: reading, ink: ink, hidden: hidden, spacing: 2)
            }
          }
        }
      }
    }
  }
}

/// One dial beside each nutrient's name and amount, or the day over a ring
/// for each nutrient.
struct FoodMedium: View {
  /// The day in short, such as "MON 7".
  let day: String
  let readings: [FoodReading]
  let style: FoodStyle
  let ink: TodayInk
  var hidden = false

  var body: some View {
    switch style {
    case .dial:
      HStack(alignment: .center, spacing: 18) {
        FoodDial(readings: readings, ink: ink, hidden: hidden)
        // Larger text drops the space between rows, then the day.
        ViewThatFits(in: .vertical) {
          legend(day: true, spacing: 8)
          legend(day: true, spacing: 4)
          legend(day: false, spacing: 2)
        }
        .frame(maxWidth: .infinity)
      }
    case .rings:
      VStack(alignment: .leading, spacing: 8) {
        dayLabel
        HStack(alignment: .center, spacing: 6) {
          ForEach(readings, id: \.nutrient) { FoodCell(reading: $0, ink: ink, hidden: hidden, spacing: 5) }
        }
        .frame(maxHeight: .infinity)
      }
    }
  }

  @ViewBuilder private var dayLabel: some View {
    if hidden {
      PlaceholderBar(width: 40, colour: ink.volt).widgetAccentable()
    } else {
      DayLabel(text: day, ink: ink)
    }
  }

  private func legend(day: Bool, spacing: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: spacing) {
      if day { dayLabel }
      if hidden {
        ForEach(readings, id: \.nutrient) { _ in
          HStack(spacing: 6) {
            Capsule().fill(ink.track).frame(width: 10, height: 4)
            PlaceholderBar(width: 42, height: 15, colour: ink.track)
            Spacer(minLength: 6)
            PlaceholderBar(width: 56, height: 15, colour: ink.track)
          }
        }
      } else {
        // Every amount in the same type, the fullest that fits.
        ViewThatFits(in: .horizontal) {
          ForEach(FoodAmount.Fit.allCases, id: \.self) { fit in
            VStack(alignment: .leading, spacing: spacing) {
              ForEach(readings, id: \.nutrient) { row($0, fit: fit) }
            }
          }
        }
      }
    }
  }

  private func row(_ reading: FoodReading, fit: FoodAmount.Fit) -> some View {
    HStack(alignment: .center, spacing: 6) {
      Capsule().fill(ink.ring(ink.food(reading))).frame(width: 10, height: 4).widgetAccentable()
      Text(reading.amount.label).font(.caption).foregroundStyle(ink.muted).lineLimit(1)
      Spacer(minLength: 6)
      FoodAmount(amount: reading.amount, colour: ink.food(reading), ink: ink, mark: false, fit: fit)
    }
  }
}

/// Up to three rings beside their amounts against the targets.
struct FoodRectangular: View {
  let readings: [FoodReading]
  let message: String
  let ink: TodayInk
  var hidden = false

  var body: some View {
    let shown = Array(readings.prefix(3))
    if shown.isEmpty {
      VStack(alignment: .leading, spacing: 1) {
        Text("byo.fitness").font(.headline).lineLimit(1).widgetAccentable()
        Text(message).font(.caption).lineLimit(2).minimumScaleFactor(0.8)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
    } else {
      HStack(spacing: 8) {
        FoodDial(readings: shown, ink: ink, hidden: hidden)
        VStack(alignment: .leading, spacing: 1) {
          ForEach(shown, id: \.nutrient) { reading in
            Text(reading.line).font(.caption).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(shown.spoken)
    }
  }
}

/// Up to three rings in one dial.
struct FoodCircular: View {
  let readings: [FoodReading]
  let message: String
  let ink: TodayInk
  var hidden = false

  var body: some View {
    let shown = Array(readings.prefix(3))
    if shown.isEmpty {
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "fork.knife").font(.title3.weight(.semibold))
      }
      .widgetAccentable()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(message)
    } else {
      FoodDial(readings: shown, ink: ink, hidden: hidden)
        .accessibilityHidden(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(shown.spoken)
    }
  }
}

// MARK: - Parts

/// Each nutrient's ring in one dial, calories outermost, drawn as the Food tab's rings are.
struct FoodDial: View {
  let readings: [FoodReading]
  let ink: TodayInk
  /// Draws the tracks alone, where iOS hides private content.
  var hidden = false

  var body: some View {
    Canvas { context, canvas in
      let size = min(canvas.width, canvas.height)
      let centre = CGPoint(x: canvas.width / 2, y: canvas.height / 2)
      let tracks = FoodRingLaps.dial(size: Double(size), count: readings.count)
      for (reading, track) in zip(readings, tracks) {
        drawFoodRing(
          &context, centre: centre, track: track, ratio: hidden ? 0 : reading.amount.ringRatio,
          colour: ink.food(reading), ink: ink)
      }
    }
    .aspectRatio(1, contentMode: .fit)
    .widgetAccentable()
    .accessibilityHidden(true)
  }
}

/// One nutrient's ring over its amount and name.
struct FoodCell: View {
  let reading: FoodReading
  let ink: TodayInk
  var hidden = false
  var spacing: CGFloat = 5

  var body: some View {
    VStack(spacing: spacing) {
      FoodDial(readings: [reading], ink: ink, hidden: hidden)
      if hidden {
        VStack(spacing: 0) {
          PlaceholderBar(width: 40, height: 15, colour: ink.track)
          PlaceholderBar(width: 30, colour: ink.track)
        }
      } else {
        VStack(spacing: 0) {
          HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(reading.amount.value.whole)
              .font(.caption.weight(.bold)).monospacedDigit()
              .foregroundStyle(ink.text)
            Text(reading.amount.unit).font(.system(size: 10)).foregroundStyle(ink.muted)
          }
          Text(reading.amount.label).font(.caption2).foregroundStyle(ink.muted)
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .layoutPriority(1)
      }
    }
    .frame(maxWidth: .infinity)
  }
}

// MARK: - Values

extension TodayEntry.Content {
  /// The day's `chosen` nutrients that the account tracks, or none without a day.
  func readings(_ chosen: Set<FoodNutrient>) -> [FoodReading] {
    guard case .day(let day) = self else { return [] }
    return day.food.readings(chosen)
  }

  /// What the Food widget says without a ring to show.
  var foodMessage: String {
    showsAccount ? "Choose a nutrient you track in Edit Widget." : message
  }
}

extension FoodReading {
  /// "1125/2400 kcal" or "57/120 g protein".
  var line: String {
    nutrient == .calories ? "\(amount.fraction) kcal" : "\(amount.fraction) \(amount.unit) \(amount.label.lowercased())"
  }

  /// "1125 of 2400 kcal" or "57 of 120 g protein", for VoiceOver.
  var spoken: String { nutrient == .calories ? amount.spoken : "\(amount.spoken) \(amount.label.lowercased())" }
}

extension [FoodReading] {
  var spoken: String { map(\.spoken).joined(separator: ", ") }
}
