import SwiftUI

/// Today's session at the top of the Watch home: its colour bar, its name
/// and its status circle. The circle replaces the state's words, so the
/// header's label says them instead.
struct TodayHeader: View {
  let snapshot: WorkoutSnapshot

  var body: some View {
    let state = PlanState(dayKet: snapshot.ket)
    HStack(alignment: .top, spacing: 8) {
      if let kind = snapshot.sessionKind {
        SessionSwatch(kind: kind, size: .bar(nil))
      }
      VStack(alignment: .leading, spacing: 3) {
        Text(snapshot.title).font(.headline)
        // The circle says "Done"; other words, such as an active rest day's, stay.
        if let status = snapshot.extraStatus {
          Text(status).font(.footnote).foregroundStyle(.secondary)
        }
      }
      Spacer(minLength: 0)
      if snapshot.ket != nil {
        StatusCircle(state: state, size: 24, surface: FitnessPalette.watchBackground, turning: true, hidden: true)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(
      snapshot.ket == nil
        ? snapshot.title : "\(snapshot.title), \((snapshot.extraStatus ?? state.label).lowercased())")
    .accessibilityAddTraits(.isHeader)
  }
}

/// The workout in progress: its session's colour, its name and the turning in-progress circle.
struct WorkoutTitle: View {
  let snapshot: WorkoutSnapshot

  var body: some View {
    HStack(spacing: 6) {
      SessionSwatch(kind: snapshot.sessionKind ?? .other, size: .sm)
      Text(snapshot.title).font(.footnote.weight(.semibold)).lineLimit(1)
      Spacer(minLength: 0)
      StatusCircle(state: .inProgress, size: 20, surface: FitnessPalette.watchBackground, turning: true, hidden: true)
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(snapshot.title), \(PlanState.inProgress.label.lowercased())")
  }
}

/// A running rest or hold, in volt on ink.
struct TimerCountdown: View {
  let title: String
  let seconds: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title).font(.footnote.weight(.semibold)).foregroundStyle(FitnessPalette.volt.opacity(0.8))
      Text(Duration.seconds(seconds).formatted(.time(pattern: .minuteSecond)))
        .font(.system(size: 44, weight: .heavy, design: .rounded))
        .monospacedDigit()
        .foregroundStyle(FitnessPalette.volt)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(FitnessPalette.voltForeground, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(FitnessPalette.borderStrongDark))
    .accessibilityElement(children: .combine)
  }
}

/// The rest that just ended: a Done circle and "Rest done".
struct RestDone: View {
  var body: some View {
    HStack(spacing: 6) {
      StatusCircle(state: .done, size: 16, hidden: true)
      Text("Rest done").font(.footnote.weight(.semibold)).foregroundStyle(FitnessPalette.doneDark)
    }
    .accessibilityElement(children: .combine)
  }
}
