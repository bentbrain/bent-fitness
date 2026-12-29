import AppIntents
import SwiftUI
import WidgetKit

// What people choose in Edit Widget, and the providers that hand the choice
// to the Today and Food widgets. Edit Widget needs iOS 17; before it, each
// widget shows its standard choice.

/// What the Today widget shows.
enum TodayShow: String, AppEnum {
  case sessionsAndFood
  case sessions

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Show"
  static let caseDisplayRepresentations: [TodayShow: DisplayRepresentation] = [
    .sessionsAndFood: "Sessions and food",
    .sessions: "Sessions only",
  ]
}

/// How the Food widget lays out its rings on the Home Screen.
enum FoodStyle: String, AppEnum {
  /// Every nutrient as a ring in one dial.
  case dial
  /// A ring for each nutrient, with its amount underneath.
  case rings

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Style"
  static let caseDisplayRepresentations: [FoodStyle: DisplayRepresentation] = [
    .dial: "One dial",
    .rings: "A ring each",
  ]
}

/// The Food widget's style and the nutrients it shows, all of them to start with.
struct FoodChoice: Equatable {
  var style = FoodStyle.dial
  var nutrients = Set(FoodNutrient.allCases)
}

/// An Edit Widget form that gives a widget its choice.
protocol WidgetChoosing {
  associatedtype Choice
  var choice: Choice { get }
}

@available(iOS 17.0, *)
struct TodayWidgetIntent: WidgetConfigurationIntent, WidgetChoosing {
  static let title: LocalizedStringResource = "Today"
  static let description = IntentDescription("Choose what the Today widget shows.")

  @Parameter(title: "Show", default: .sessionsAndFood)
  var show: TodayShow

  var choice: TodayShow { show }
}

@available(iOS 17.0, *)
struct FoodWidgetIntent: WidgetConfigurationIntent, WidgetChoosing {
  static let title: LocalizedStringResource = "Food"
  static let description = IntentDescription("Choose the rings the Food widget shows.")

  @Parameter(title: "Style", default: .dial)
  var style: FoodStyle
  @Parameter(title: "Calories", default: true)
  var calories: Bool
  @Parameter(title: "Protein", default: true)
  var protein: Bool
  @Parameter(title: "Carbs", default: true)
  var carbs: Bool
  @Parameter(title: "Fat", default: true)
  var fat: Bool
  @Parameter(title: "Fibre", default: true)
  var fibre: Bool

  var choice: FoodChoice {
    let shown: [(FoodNutrient, Bool)] = [
      (.calories, calories), (.protein, protein), (.carbs, carbs), (.fat, fat), (.fibre, fibre),
    ]
    return FoodChoice(style: style, nutrients: Set(shown.filter(\.1).map(\.0)))
  }
}

/// One moment of a widget's timeline, with what the person chose to show.
struct ChoiceEntry<Choice>: TimelineEntry {
  let today: TodayEntry
  let choice: Choice

  var date: Date { today.date }

  static func placeholder(_ choice: Choice) -> ChoiceEntry {
    ChoiceEntry(today: TodayEntry(date: Date(), content: .day(.sample)), choice: choice)
  }

  /// The widget as it is now. The widget gallery shows a sample day until the app has written one.
  static func now(_ choice: Choice, preview: Bool) -> ChoiceEntry {
    let today = TodayTimeline.entries(TodayStore.read(), now: Date())[0]
    return preview && !today.content.showsAccount ? placeholder(choice) : ChoiceEntry(today: today, choice: choice)
  }

  static func timeline(_ choice: Choice) -> Timeline<ChoiceEntry> {
    let now = Date()
    let entries = TodayTimeline.entries(TodayStore.read(), now: now)
    // The app reloads the timeline each time it writes a snapshot. A snapshot
    // that can't be read yet, as before the first unlock after a restart, is
    // read again in 15 minutes.
    let unreadable = entries.first?.content == .missing
    return Timeline(
      entries: entries.map { ChoiceEntry(today: $0, choice: choice) },
      policy: unreadable ? .after(now.addingTimeInterval(15 * 60)) : .never)
  }
}

/// Shows the standard choice, before iOS 17.
struct StandardProvider<Choice>: TimelineProvider {
  let choice: Choice

  func placeholder(in context: Context) -> ChoiceEntry<Choice> { .placeholder(choice) }

  func getSnapshot(in context: Context, completion: @escaping (ChoiceEntry<Choice>) -> Void) {
    completion(.now(choice, preview: context.isPreview))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ChoiceEntry<Choice>>) -> Void) {
    completion(ChoiceEntry.timeline(choice))
  }
}

/// Shows what the person chose in Edit Widget, or `standard` in the placeholder.
@available(iOS 17.0, *)
struct ChosenProvider<Intent: WidgetConfigurationIntent & WidgetChoosing>: AppIntentTimelineProvider {
  let standard: Intent.Choice

  func placeholder(in context: Context) -> ChoiceEntry<Intent.Choice> { .placeholder(standard) }

  func snapshot(for configuration: Intent, in context: Context) async -> ChoiceEntry<Intent.Choice> {
    .now(configuration.choice, preview: context.isPreview)
  }

  func timeline(for configuration: Intent, in context: Context) async -> Timeline<ChoiceEntry<Intent.Choice>> {
    ChoiceEntry.timeline(configuration.choice)
  }
}
