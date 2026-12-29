import ActivityKit
import SwiftUI
import WidgetKit

@main
struct WorkoutActivityBundle: WidgetBundle {
  var body: some Widget {
    WorkoutActivityWidget()
    TodayWidget()
    FoodWidget()
  }
}

/// The workout Live Activity on the Lock Screen and in the Dynamic Island.
/// The session colour marks the workout, the set track shows the sets
/// handled, and a running rest or hold counts down in volt on ink.
struct WorkoutActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      LockScreenView(view: Content(context))
        .activityBackgroundTint(FitnessPalette.cardAdaptive)
    } dynamicIsland: { context in
      let view = Content(context)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 6) {
            SessionSwatch(kind: view.kind, size: .sm)
            Text(view.leadingTitle).font(.caption.weight(.semibold)).lineLimit(1)
          }
          .padding(.leading, 4)
          .environment(\.colorScheme, .dark)
        }
        DynamicIslandExpandedRegion(.trailing) {
          view.countdown(font: .title2.weight(.bold))
            .foregroundStyle(view.counting ? FitnessPalette.volt : FitnessPalette.foregroundDark)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Text(view.headline).font(.headline).lineLimit(1)
            Text(view.subline).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
            if let whole = view.finalTimer {
              HStack(spacing: 4) {
                Text("Hold ends in")
                Text(timerInterval: whole, countsDown: true).monospacedDigit()
              }
              .font(.caption).foregroundStyle(.secondary)
            }
            SetTrack(completed: view.state.completed, total: view.state.total, fill: FitnessPalette.volt,
                     track: FitnessPalette.trackDark)
          }
          .padding(.horizontal, 4)
          .environment(\.colorScheme, .dark)
        }
      } compactLeading: {
        SessionSwatch(kind: view.kind, size: .md)
          .environment(\.colorScheme, .dark)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(view.attributes.workoutName)
      } compactTrailing: {
        view.compact
      } minimal: {
        view.minimal
      }
      .keylineTint(FitnessPalette.session(view.kind, .dark))
    }
  }
}

/// What a context shows, shared by the Lock Screen and Dynamic Island.
struct Content {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutActivityAttributes.ContentState
  let isStale: Bool
  var kind: SessionKind { state.sessionKind }

  init(attributes: WorkoutActivityAttributes, state: WorkoutActivityAttributes.ContentState, isStale: Bool) {
    self.attributes = attributes
    self.state = state
    self.isStale = isStale
  }

  init(_ context: ActivityViewContext<WorkoutActivityAttributes>) {
    self.init(attributes: context.attributes, state: context.state, isStale: context.isStale)
  }

  // The activity goes stale at the end of a rest, or of a whole hold, so
  // staleness alone says the timer is done. While the app is suspended it
  // can't move a hold to its next phase; that phase's countdown stops at
  // 0:00 and the countdown to the end of the whole hold keeps running.

  /// A rest or hold is running.
  var counting: Bool { state.timer != nil && !isStale }
  /// The rest or hold ended before the app updated the activity.
  var ended: Bool { state.timerEnd != nil && isStale }
  /// The countdown to the end of the whole hold, while it runs.
  var finalTimer: ClosedRange<Date>? { counting ? state.finalTimer : nil }

  var leadingTitle: String { ended ? state.doneTitle : state.phase == "lift" ? attributes.workoutName : state.title }
  var headline: String { ended ? state.doneTitle : state.exercise }
  var subline: String { ended ? state.doneDetail : state.detail }

  /// The countdown, or the session's elapsed time while lifting.
  @ViewBuilder func countdown(font: Font) -> some View {
    if counting, let timer = state.timer {
      Text(timerInterval: timer, countsDown: true)
        .font(font).monospacedDigit().multilineTextAlignment(.trailing)
    } else if ended {
      Text("0:00").font(font).monospacedDigit()
    } else {
      Text(attributes.startedAt, style: .timer)
        .font(font).monospacedDigit().multilineTextAlignment(.trailing)
    }
  }

  /// The compact Dynamic Island's trailing part: the countdown to the end of
  /// the rest or whole hold in volt, a Done circle once it ends, or sets handled.
  @ViewBuilder var compact: some View {
    if let timer = finalTimer ?? (counting ? state.timer : nil) {
      Text(timerInterval: timer, countsDown: true)
        .monospacedDigit().frame(maxWidth: 44).multilineTextAlignment(.trailing)
        .foregroundStyle(FitnessPalette.volt)
    } else if ended {
      StatusCircle(state: .done, size: 16, surface: FitnessPalette.voltForeground)
        .environment(\.colorScheme, .dark)
        .accessibilityLabel(state.doneTitle)
    } else {
      Text("\(state.completed)/\(state.total)").monospacedDigit()
        .foregroundStyle(FitnessPalette.foregroundDark)
        .accessibilityLabel(setsLabel)
    }
  }

  /// The minimal Dynamic Island: the session's colour, or a Done circle once the rest ends.
  @ViewBuilder var minimal: some View {
    if ended {
      StatusCircle(state: .done, size: 16)
        .environment(\.colorScheme, .dark)
        .accessibilityLabel(state.doneTitle)
    } else {
      SessionSwatch(kind: kind, size: .md)
        .environment(\.colorScheme, .dark)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenPhase)
    }
  }

  /// The workout and what it's doing, for the presentations that show only its colour.
  var spokenPhase: String {
    counting ? "\(attributes.workoutName), \(state.title)" : "\(attributes.workoutName), \(setsLabel)"
  }

  /// "5 of 12 sets handled", for the set track that shows it.
  var setsLabel: String { "\(state.completed) of \(state.total) sets handled" }
}

/// One segment per set, filled once the set is handled. The track is a
/// picture of the count, so VoiceOver reads the count instead.
struct SetTrack: View {
  let completed: Int
  let total: Int
  let fill: Color
  let track: Color
  /// Above 24 sets the bar shows the count beside it, unless the surface shows it elsewhere.
  var count = true

  var body: some View {
    Group {
      if total > 0 && total <= 24 {
        HStack(spacing: total > 12 ? 2 : 3) {
          ForEach(0..<total, id: \.self) { index in
            Capsule().fill(index < completed ? fill : track)
              .widgetAccentable(index < completed)
          }
        }
        .frame(height: 5)
      } else {
        // Too many sets for one segment each: a bar, with the count beside it.
        HStack(spacing: 8) {
          GeometryReader { proxy in
            ZStack(alignment: .leading) {
              Capsule().fill(track)
              Capsule().fill(fill)
                .frame(width: proxy.size.width * min(1, Double(completed) / Double(max(total, 1))))
                .widgetAccentable()
            }
          }
          .frame(height: 5)
          if count {
            Text("\(completed)/\(total)").font(.caption2.weight(.semibold)).monospacedDigit().fixedSize()
          }
        }
      }
    }
    .frame(minHeight: 5)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(completed) of \(total) sets handled")
  }
}

struct LockScreenView: View {
  let view: Content
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        SessionSwatch(kind: view.kind, size: .sm)
        Text(view.attributes.workoutName).font(.footnote.weight(.semibold)).lineLimit(1)
        Spacer(minLength: 4)
        if view.state.total > 24 {
          Text("\(view.state.completed)/\(view.state.total)").font(.footnote.weight(.semibold)).monospacedDigit()
            .accessibilityHidden(true)
        }
        Text(view.attributes.startedAt, style: .timer)
          .font(.footnote).monospacedDigit().foregroundStyle(FitnessPalette.muted(scheme))
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 64, alignment: .trailing)
      }
      if view.counting {
        // A running rest or hold: the exercise, what comes next and the whole hold beside the timer,
        // so the card stays within the Lock Screen's height at larger text sizes.
        HStack(alignment: .center, spacing: 12) {
          VStack(alignment: .leading, spacing: 2) {
            headline
            if view.finalTimer != nil {
              // A running hold: the set alone fits its one line at large text sizes, as the
              // timer beside it and the line below show the seconds. VoiceOver reads the full detail.
              Text(view.state.setLabel ?? view.subline).font(.footnote).foregroundStyle(FitnessPalette.muted(scheme))
                .lineLimit(1).minimumScaleFactor(0.8)
                .accessibilityLabel(view.subline)
            } else {
              subline(lines: 2)
            }
            holdEnds
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          TimerPanel(view: view)
        }
      } else if view.ended {
        // Once a rest or hold ends, the Done circle beside the done title and what comes next,
        // which keep nearly the card's full width.
        HStack(alignment: .top, spacing: 10) {
          StatusCircle(state: .done, size: 24, surface: FitnessPalette.card(scheme), hidden: true)
          VStack(alignment: .leading, spacing: 2) {
            Text(view.state.doneTitle).font(.headline).lineLimit(1)
              .foregroundStyle(FitnessPalette.done(scheme))
            subline(lines: 2)
          }
        }
        .accessibilityElement(children: .combine)
      } else {
        headline
        subline(lines: 2)
      }
      SetTrack(completed: view.state.completed, total: view.state.total, fill: FitnessPalette.primary(scheme),
               track: FitnessPalette.track(scheme), count: false)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
  }

  private var headline: some View {
    Text(view.headline)
      .font(.system(size: 24, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
  }

  private func subline(lines: Int) -> some View {
    Text(view.subline).font(.footnote).foregroundStyle(FitnessPalette.muted(scheme))
      .lineLimit(lines).minimumScaleFactor(0.8)
      .fixedSize(horizontal: false, vertical: true)
  }

  @ViewBuilder private var holdEnds: some View {
    if let whole = view.finalTimer {
      HStack(spacing: 4) {
        Text("Hold ends in")
        Text(timerInterval: whole, countsDown: true).monospacedDigit()
      }
      .font(.caption).foregroundStyle(FitnessPalette.muted(scheme)).lineLimit(1)
    }
  }
}

/// A running rest or hold in volt on ink.
struct TimerPanel: View {
  let view: Content

  var body: some View {
    VStack(spacing: 0) {
      Text(view.state.title).font(.caption2.weight(.semibold)).textCase(.uppercase).lineLimit(1)
        .foregroundStyle(FitnessPalette.volt.opacity(0.8))
      view.countdown(font: .system(size: 34, weight: .heavy))
        .foregroundStyle(FitnessPalette.volt)
        .lineLimit(1).minimumScaleFactor(0.6)
    }
    .padding(.horizontal, 8)
    .frame(width: 116, height: 62)
    .background(FitnessPalette.voltForeground, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    .accessibilityElement(children: .combine)
  }
}
