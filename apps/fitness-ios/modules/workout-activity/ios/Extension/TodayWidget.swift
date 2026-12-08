import SwiftUI
import WidgetKit

/// One moment of the Today widget's timeline.
struct TodayEntry: TimelineEntry {
  enum Content: Equatable {
    /// The day the account is on, from the app's snapshot.
    case day(TodaySnapshot.Day)
    /// Signed out: no account data, a prompt to sign in.
    case signedOut
    /// Signed in with no plan chosen yet: no account data, a prompt to choose a plan.
    case settingUp
    /// The app hasn't written a snapshot yet.
    case missing
    /// The snapshot's days have all passed.
    case outOfDate
  }

  let date: Date
  let content: Content
}

/// The timeline for a snapshot: the current day now, then each later day
/// from its midnight in the account timezone, then a prompt to open the app
/// once the snapshot's last day ends.
enum TodayTimeline {
  static func entries(_ snapshot: TodaySnapshot?, now: Date) -> [TodayEntry] {
    guard let snapshot else { return [TodayEntry(date: now, content: .missing)] }
    guard snapshot.signedIn, let days = snapshot.days?.sorted(by: { $0.start < $1.start }), let last = days.last
    else { return [TodayEntry(date: now, content: snapshot.settingUp ? .settingUp : .signedOut)] }
    guard now < last.endDate else { return [TodayEntry(date: now, content: .outOfDate)] }
    // The day under way, or the first day when the clock is behind the snapshot.
    let current = days.last { $0.startDate <= now } ?? days.first
    var entries = current.map { [TodayEntry(date: now, content: .day($0))] } ?? []
    entries += days.filter { $0.startDate > now }.map { TodayEntry(date: $0.startDate, content: .day($0)) }
    entries.append(TodayEntry(date: last.endDate, content: .outOfDate))
    return entries
  }
}

struct TodayProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), content: .day(.sample))
  }

  func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
    let entry = TodayTimeline.entries(TodayStore.read(), now: Date())[0]
    // The widget gallery shows a sample day until the app has written one.
    completion(context.isPreview && !entry.content.showsAccount ? placeholder(in: context) : entry)
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
    let now = Date()
    let entries = TodayTimeline.entries(TodayStore.read(), now: now)
    // The app reloads the timeline each time it writes a snapshot. A snapshot
    // that can't be read yet, as before the first unlock after a restart, is
    // read again in 15 minutes.
    let unreadable = entries.first?.content == .missing
    completion(Timeline(entries: entries, policy: unreadable ? .after(now.addingTimeInterval(15 * 60)) : .never))
  }
}

/// Today's plan and food on the Home Screen and the Lock Screen.
struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "TodayWidget", provider: TodayProvider()) { entry in
      TodayWidgetView(entry: entry)
    }
    .configurationDisplayName("Today")
    .description("Today's sessions, and calories and protein against your targets.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
  }
}

struct TodayWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: TodayEntry

  var body: some View {
    TodayFamilyView(family: family, content: entry.content)
  }
}

/// The widget for one family, laid out for its size. The Home Screen
/// families sit on the app's ink card in light and dark mode.
struct TodayFamilyView: View {
  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.redactionReasons) private var redaction
  let family: WidgetFamily
  let content: TodayEntry.Content

  var body: some View {
    let ink = TodayInk(fullColor: renderingMode == .fullColor)
    // The account's plan and food are redacted where iOS hides private
    // content, such as on the Lock Screen while the iPhone is locked.
    let sensitive = content.showsAccount
    // A Small or Medium card hiding private content opens the app without a dated link.
    let cardLink = redaction.contains(.privacy) ? nil : content.link(\.week)
    switch family {
    case .systemMedium:
      TodayMedium(content: content, ink: ink)
        .privacySensitive(sensitive)
        .todayCard()
        .widgetURL(cardLink)
    case .accessoryRectangular:
      TodayRectangular(content: content)
        .privacySensitive(sensitive)
        .todayBackground(Color.clear, padded: false)
        .widgetURL(content.link(\.week))
    case .accessoryCircular:
      TodayCircular(content: content)
        .privacySensitive(sensitive)
        .todayBackground(Color.clear, padded: false)
        .widgetURL(content.link(\.food))
    case .accessoryInline:
      TodayInline(content: content)
        .privacySensitive(sensitive)
        .widgetURL(content.link(\.week))
    default:
      TodaySmall(content: content, ink: ink)
        .privacySensitive(sensitive)
        .todayCard()
        .widgetURL(cardLink)
    }
  }
}

// MARK: - Families

/// The day in volt, the session ring beside calories and protein, then the
/// next session and how the day is going. Where calories and protein don't
/// fit beside the ring with their targets and units, as on a narrow widget,
/// the ring sits beside the next session and calories and protein take the
/// full width below. Where iOS hides private content, it shows `PrivateSmall`.
struct TodaySmall: View {
  @Environment(\.redactionReasons) private var redaction
  let content: TodayEntry.Content
  let ink: TodayInk

  var body: some View {
    if case .day = content, redaction.contains(.privacy) {
      PrivateSmall(ink: ink)
    } else if case .day(let day) = content {
      VStack(alignment: .leading, spacing: 0) {
        DayLabel(text: day.shortLabel, ink: ink)
        Spacer(minLength: 6)
        ViewThatFits(in: .horizontal) {
          beside(day, fit: .full)
          beside(day, fit: .small)
          VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: 10) {
              SessionRing(day: day, ink: ink, size: 40, stroke: 7)
              next(day)
            }
            Spacer(minLength: 6)
            FoodLines(food: day.food, ink: ink, fits: FoodAmount.Fit.allCases, spacing: 5)
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel([day.spokenDate, day.spokenSessions, day.food.spoken].joined(separator: ". "))
    } else {
      MessageView(content: content, ink: ink)
    }
  }

  /// The ring beside calories and protein, each read in full in `fit`, then the next session.
  private func beside(_ day: TodaySnapshot.Day, fit: FoodAmount.Fit) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .center, spacing: 8) {
        SessionRing(day: day, ink: ink, size: 48, stroke: 8)
        FoodLines(food: day.food, ink: ink, fits: [fit])
      }
      Spacer(minLength: 6)
      next(day)
    }
  }

  /// The next session still to finish, or the day's title, and the line under it.
  /// Its width doesn't count when choosing a layout, since a long name shrinks or truncates.
  private func next(_ day: TodaySnapshot.Day) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(day.headline)
        .font(.subheadline.weight(.heavy))
        .foregroundStyle(ink.text)
        .lineLimit(1).minimumScaleFactor(0.75)
      if let line = day.summary {
        Text(line)
          .font(.caption2)
          .foregroundStyle(ink.muted)
          .lineLimit(1).minimumScaleFactor(0.85)
      }
    }
    .frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
  }
}

/// The day and each session on the left, opening Week; the Food rings and
/// the amounts against their targets on the right, opening Food. Where iOS
/// hides private content, it shows `PrivateMedium`.
struct TodayMedium: View {
  @Environment(\.redactionReasons) private var redaction
  let content: TodayEntry.Content
  let ink: TodayInk

  var body: some View {
    if case .day = content, redaction.contains(.privacy) {
      PrivateMedium(ink: ink)
    } else if case .day(let day) = content {
      HStack(alignment: .center, spacing: 14) {
        link(day.links.week) {
          VStack(alignment: .leading, spacing: 0) {
            DayLabel(text: day.mediumLabel, ink: ink)
            Spacer(minLength: 8)
            SessionList(rows: day.rows, ink: ink)
            Spacer(minLength: 0)
          }
          .multilineTextAlignment(.leading)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel([day.spokenDate, day.spokenSessions].joined(separator: ". "))
        }
        link(day.links.food) {
          VStack(alignment: .center, spacing: 7) {
            FoodRings(food: day.food, ink: ink, size: 94)
            VStack(alignment: .leading, spacing: 3) {
              FoodAmount(amount: day.food.calories, colour: ink.kcal(day.food.calories), ink: ink)
              FoodAmount(amount: day.food.protein, colour: ink.protein(day.food.protein), ink: ink)
            }
          }
          .fixedSize(horizontal: true, vertical: false)
          .frame(maxHeight: .infinity)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(day.food.spoken)
        }
      }
    } else {
      MessageView(content: content, ink: ink)
    }
  }

  /// A part of the widget that opens its own place in the app.
  @ViewBuilder private func link<Label: View>(_ url: String, @ViewBuilder label: () -> Label) -> some View {
    if let destination = URL(string: url) {
      Link(destination: destination, label: label)
    } else {
      label()
    }
  }
}

struct TodayRectangular: View {
  let content: TodayEntry.Content

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if case .day(let day) = content {
        HStack(spacing: 5) {
          StatusCircle(state: day.plan.planState, size: 16, tint: .primary, hidden: true)
          Text(day.plan.title).font(.headline).lineLimit(1)
        }
        .widgetAccentable()
        if let line = day.plan.extraStatus ?? day.plan.detail {
          Text(line).font(.caption).lineLimit(1).minimumScaleFactor(0.8)
        }
        Text("\(day.food.calories.fraction) kcal · \(day.food.protein.fraction) g protein")
          .font(.caption).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
      } else {
        Text("bent Fitness").font(.headline).lineLimit(1).widgetAccentable()
        Text(content.message).font(.caption).lineLimit(2).minimumScaleFactor(0.8)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(content.planLabel ?? "bent Fitness. \(content.message)")
  }
}

struct TodayCircular: View {
  let content: TodayEntry.Content

  var body: some View {
    if case .day(let day) = content {
      let calories = day.food.calories
      let target = max(calories.target ?? 0, 1)
      Gauge(value: min(calories.value, target), in: 0...target) {
        Image(systemName: "flame.fill")
      } currentValueLabel: {
        VStack(spacing: 1) {
          StatusCircle(state: day.plan.planState, size: 16, tint: .primary, hidden: true)
          Text(calories.value.whole).monospacedDigit().minimumScaleFactor(0.5)
        }
      }
      .gaugeStyle(.accessoryCircular)
      .widgetAccentable()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(day.plan.spoken). \(calories.fraction) kcal")
    } else {
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "figure.strengthtraining.traditional").font(.title3.weight(.semibold))
      }
      .widgetAccentable()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(content.message)
    }
  }
}

struct TodayInline: View {
  let content: TodayEntry.Content

  var body: some View {
    if case .day(let day) = content {
      Label {
        Text("\(day.plan.title) · \(day.food.calories.value.whole) kcal")
      } icon: {
        InlineStatus(state: day.plan.planState)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(day.plan.spoken), \(day.food.calories.value.whole) kcal")
    } else {
      Text(content.shortMessage)
    }
  }
}

// MARK: - Parts

/// The day in small volt capitals, such as "MON 7 · 1 OF 2 DONE".
struct DayLabel: View {
  let text: String
  let ink: TodayInk

  var body: some View {
    Text(text)
      .font(.caption2.weight(.bold))
      .tracking(0.6)
      .foregroundStyle(ink.volt)
      .lineLimit(1).minimumScaleFactor(0.8)
      .widgetAccentable()
  }
}

/// A session's name with its facts line, and its status circle, in volt
/// once done.
struct SessionList: View {
  let rows: [TodayRow]
  let ink: TodayInk

  var body: some View {
    // Every session with its facts, then without, then as many as fit.
    ViewThatFits(in: .vertical) {
      list(rows, facts: true)
      list(rows, facts: false)
      list(Array(rows.prefix(3)), facts: false, more: rows.count - 3)
      list(Array(rows.prefix(2)), facts: false, more: rows.count - 2)
    }
  }

  private func list(_ shown: [TodayRow], facts: Bool, more: Int = 0) -> some View {
    VStack(alignment: .leading, spacing: facts ? 10 : 6) {
      ForEach(Array(shown.enumerated()), id: \.offset) { _, row in
        HStack(alignment: .center, spacing: 8) {
          VStack(alignment: .leading, spacing: 1) {
            Text(row.name)
              .font(.subheadline.weight(.bold))
              .foregroundStyle(ink.text)
              .lineLimit(1).minimumScaleFactor(0.8)
            if facts, let detail = row.detail {
              Text(detail)
                .font(.caption2).monospacedDigit()
                .foregroundStyle(ink.muted)
                .lineLimit(1).minimumScaleFactor(0.85)
            }
          }
          Spacer(minLength: 4)
          StatusCircle(
            state: row.state, added: row.added, size: 18, surface: FitnessPalette.ink, tint: ink.status(row.state),
            hidden: true)
        }
      }
      if more > 0 {
        Text("\(more) more").font(.caption2.weight(.semibold)).foregroundStyle(ink.muted)
      }
    }
  }
}

// MARK: - Private content

/// The Small widget where iOS hides private content, such as on the Lock
/// Screen of a locked iPhone: the same card every day, with the day label's
/// place in volt and grey marks in fixed sizes where the ring, calories,
/// protein and next session go.
struct PrivateSmall: View {
  let ink: TodayInk

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      PlaceholderBar(width: 40, colour: ink.volt).widgetAccentable()
      Spacer(minLength: 6)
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
      Spacer(minLength: 6)
      VStack(alignment: .leading, spacing: 4) {
        PlaceholderBar(width: 84, height: 18, colour: ink.track)
        PlaceholderBar(width: 56, colour: ink.track)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(TodayEntry.Content.privateLabel)
  }
}

/// The Medium widget where iOS hides private content: the same card every
/// day, with the day label's place in volt, two grey session rows with empty
/// circles, and the Food rings' tracks with grey amounts.
struct PrivateMedium: View {
  let ink: TodayInk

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
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(TodayEntry.Content.privateLabel)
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

/// The status circle drawn as a template image, the one kind of picture an inline widget shows.
struct InlineStatus: View {
  let state: PlanState

  var body: some View {
    let renderer = ImageRenderer(content: StatusCircle(state: state, size: 16, tint: FitnessPalette.voltForeground, hidden: true))
    renderer.scale = 3
    if let image = renderer.uiImage {
      return Image(uiImage: image).renderingMode(.template)
    }
    return Image(systemName: "circle")
  }
}

/// The widget without a day to show: signed out, not opened yet, or out of date.
struct MessageView: View {
  let content: TodayEntry.Content
  let ink: TodayInk

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      DayLabel(text: "bent Fitness", ink: ink)
      Text(content.message)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(ink.text)
        .lineLimit(4).minimumScaleFactor(0.8)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .combine)
  }
}

// MARK: - Values

/// A row on the medium widget: a session, or the rest day.
struct TodayRow {
  let name: String
  let detail: String?
  let state: PlanState
  let added: Bool
}

extension TodayEntry.Content {
  /// What VoiceOver reads where iOS hides private content.
  static let privateLabel = "Today's plan and food are hidden."

  /// Whether the widget shows the account's plan and food.
  var showsAccount: Bool {
    if case .day = self { return true }
    return false
  }

  var message: String {
    switch self {
    case .signedOut: return "Sign in to see today's plan and food."
    case .settingUp: return "Choose a plan in bent Fitness to see today's plan and food."
    case .outOfDate: return "Open bent Fitness to update today's plan."
    default: return "Open bent Fitness to see today's plan and food."
    }
  }

  var shortMessage: String {
    self == .signedOut ? "Sign in to bent Fitness" : self == .settingUp ? "Choose a plan in bent Fitness" : "Open bent Fitness"
  }

  /// What VoiceOver reads for the plan on the Lock Screen, or nil to read the text as shown.
  var planLabel: String? {
    guard case .day(let day) = self else { return nil }
    let food = "\(day.food.calories.fraction) kcal, \(day.food.protein.fraction) g protein"
    return [day.plan.spoken, day.plan.detail, food].compactMap { $0 }.joined(separator: ". ")
  }

  /// The link to the day's place in the app, or none without a day.
  func link(_ path: KeyPath<TodaySnapshot.Links, String>) -> URL? {
    guard case .day(let day) = self else { return nil }
    return URL(string: day.links[keyPath: path])
  }
}

extension TodaySnapshot.Plan {
  /// Words the status circle doesn't say, such as an active rest day's "Activity recorded".
  var extraStatus: String? { status == planState.label || status.isEmpty ? nil : status }

  /// The session and its state in words, such as "Strength A, planned", "Rest day" or
  /// "Rest day, activity recorded".
  var spoken: String {
    let state = extraStatus ?? planState.label
    return state.lowercased() == title.lowercased() ? title : "\(title), \(state.lowercased())"
  }
}

extension TodaySnapshot.Amount {
  /// "1125/2400", or "40" without a target.
  var fraction: String { target.map { "\(value.whole)/\($0.whole)" } ?? value.whole }

  /// "626 of 2750 kcal", or "40 g" without a target.
  var spoken: String { target.map { "\(value.whole) of \($0.whole) \(unit)" } ?? "\(value.whole) \(unit)" }
}

extension Double {
  /// The value as a whole number, such as 1125.
  var whole: String { String(Int(rounded())) }
}

extension TodaySnapshot.Day {
  /// A synthetic day for the widget gallery and placeholders.
  static let sample = TodaySnapshot.Day(
    day: "2026-01-05", start: 0, end: 0,
    plan: TodaySnapshot.Plan(
      kind: "strength", title: "2 sessions", detail: "Strength A · Easy run", state: "planned", status: "Planned",
      session: "other"),
    sessions: [
      TodaySnapshot.Session(name: "Strength A", detail: "45 min · 6 exercises", state: "planned", session: "a"),
      TodaySnapshot.Session(name: "Easy run", detail: "5 km · 30:00", state: "done", session: "run"),
    ],
    food: TodaySnapshot.Food(
      calories: TodaySnapshot.Amount(label: "Calories", unit: "kcal", value: 1125, target: 2400, tone: "default"),
      protein: TodaySnapshot.Amount(label: "Protein", unit: "g", value: 57, target: 120, tone: "default"),
      nutrients: []),
    links: TodaySnapshot.Links(week: "", food: ""))
}

extension View {
  /// The Home Screen widget's ink card, with the content in the dark theme.
  func todayCard() -> some View {
    environment(\.colorScheme, .dark).todayBackground(FitnessPalette.ink, padded: true)
  }

  /// The widget's background: the container background from iOS 17, and
  /// padding with the background before it.
  @ViewBuilder func todayBackground(_ color: Color, padded: Bool) -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(color, for: .widget)
    } else if padded {
      padding().background(color)
    } else {
      self
    }
  }
}

extension TodaySnapshot.Day {
  /// The calendar day, at midnight UTC so it formats as written.
  private var calendarDay: Date? { TodayDate.parser.date(from: day) }

  /// "MON 7".
  var shortLabel: String { calendarDay.map { TodayDate.short.string(from: $0).uppercased() } ?? day }

  /// "Monday 7 December", for VoiceOver.
  var spokenDate: String { calendarDay.map { TodayDate.spoken.string(from: $0) } ?? day }

  /// "1 of 2 done" for a day of several planned sessions, or nil.
  var doneCount: String? { plannedSessions.count > 1 ? "\(sessionsDone) of \(plannedSessions.count) done" : nil }

  /// "MON 7 · 1 OF 2 DONE", or "MON 7" for a day of one session or none.
  var mediumLabel: String { [shortLabel, doneCount?.uppercased()].compactMap { $0 }.joined(separator: " · ") }

  /// The first session still to finish, which the small widget names.
  private var nextSession: TodaySnapshot.Session? { daySessions.first { $0.planState != .done } }

  /// The small widget's name: the first session still to finish, or the day's title.
  var headline: String { nextSession?.name ?? plan.title }

  /// The small widget's line under the name: how many sessions are done, the
  /// one session's state and facts, or what a rest day has next.
  var summary: String? {
    if let doneCount { return doneCount }
    guard let session = nextSession ?? daySessions.first else { return plan.extraStatus ?? plan.detail }
    let state = session.planState == .planned ? nil : session.planState.label
    let line = [state, session.detail].compactMap { $0 }.joined(separator: " · ")
    return line.isEmpty ? nil : line
  }

  /// The medium widget's rows: each session, or the rest day.
  var rows: [TodayRow] {
    let sessions = daySessions
    guard !sessions.isEmpty else {
      return [TodayRow(name: plan.title, detail: plan.extraStatus ?? plan.detail, state: plan.planState, added: false)]
    }
    return sessions.map { TodayRow(name: $0.name, detail: $0.detail, state: $0.planState, added: $0.added ?? false) }
  }

  /// The sessions in words, such as "1 of 2 sessions done. Strength A, planned,
  /// about 45 min · 6 exercises. Easy run, done", or "Rest day. Next: Fri 11 Dec · Strength A".
  var spokenSessions: String {
    let sessions = daySessions
    guard !sessions.isEmpty else { return [plan.spoken, plan.detail].compactMap { $0 }.joined(separator: ". ") }
    let count = plannedSessions.count > 1 ? "\(sessionsDone) of \(plannedSessions.count) sessions done" : nil
    let each = sessions.map { session in
      [session.name, session.planState.label(added: session.added ?? false).lowercased(), session.detail]
        .compactMap { $0 }.joined(separator: ", ")
    }
    return ([count].compactMap { $0 } + each).joined(separator: ". ")
  }
}

/// How the widget writes a day.
private enum TodayDate {
  static let parser = formatter("yyyy-MM-dd")
  static let short = formatter("EEE d")
  static let spoken = formatter("EEEE d MMMM")

  private static func formatter(_ format: String) -> DateFormatter {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "UTC")
    formatter.dateFormat = format
    return formatter
  }
}

extension TodaySnapshot.Food {
  /// "626 of 2750 kcal, 22 of 120 g protein".
  var spoken: String { "\(calories.spoken), \(protein.spoken) protein" }
}
