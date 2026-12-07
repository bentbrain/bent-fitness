import SwiftUI
import WidgetKit

// The Today widget's rings, food readings and colours on the ink card.

/// One segment per session in its colour, starting at 12 o'clock with gaps
/// between, like the app's totals rings: a full stroke once done, the same
/// colour faint while planned, dashed over the faint stroke while in progress,
/// and a thin muted line once not recorded or skipped. One session fills
/// the ring. A rest day is a faint ring, in volt once activity is recorded.
/// Where iOS redacts private content, every day shows the same unbroken
/// track. The words around it say the same, so VoiceOver skips it.
struct SessionRing: View {
  @Environment(\.redactionReasons) private var redaction
  let day: TodaySnapshot.Day
  let ink: TodayInk
  var size: CGFloat = 58
  var stroke: CGFloat = 9

  var body: some View {
    let sessions = day.daySessions
    let hidden = redaction.contains(.privacy)
    let restDone = sessions.isEmpty && day.plan.planState == .done
    Canvas { context, canvas in
      let centre = CGPoint(x: canvas.width / 2, y: canvas.height / 2)
      let radius = (min(canvas.width, canvas.height) - stroke) / 2
      let scale = size / 44
      guard !sessions.isEmpty, !hidden else {
        let ring = Path(ellipseIn: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2))
        context.stroke(ring, with: .color(restDone && !hidden ? ink.volt : ink.track), lineWidth: stroke)
        return
      }
      let count = Double(sessions.count)
      let circumference = 2 * Double.pi * Double(radius)
      let slot = circumference / count
      // A quarter of each slot at most, so a busy day keeps every arc.
      let gap = sessions.count > 1 ? min(3 * Double(scale), slot / 4) : 0
      let sweep = (slot - gap) / circumference * 360
      for (index, session) in sessions.enumerated() {
        let from = Double(index) * 360 / count
        let arc = ringArc(centre: centre, radius: radius, from: from, to: from + sweep)
        let colour = ink.session(session.sessionKind)
        switch session.planState {
        case .done:
          context.stroke(arc, with: .color(colour), lineWidth: stroke)
        case .inProgress:
          context.stroke(arc, with: .color(colour.opacity(ink.faint)), lineWidth: stroke)
          let dash = StrokeStyle(lineWidth: stroke, lineCap: .butt, dash: [6 * scale, 3 * scale])
          context.stroke(arc, with: .color(colour), style: dash)
        case .notRecorded, .skipped:
          context.stroke(arc, with: .color(ink.muted.opacity(0.6)), lineWidth: 1.5 * scale)
        case .planned, .rest:
          context.stroke(arc, with: .color(colour.opacity(ink.faint)), lineWidth: stroke)
        }
      }
    }
    .frame(width: size, height: size)
    .widgetAccentable()
    .accessibilityHidden(true)
  }
}

/// The calorie (outer) and protein (inner) rings as the Food tab draws them:
/// each lap fades from a pale start to full colour at its round end, laps
/// blend past the target, and calories turn rose once over. No text sits
/// inside; the amounts beside them carry the numbers. Where iOS redacts
/// private content, only the tracks show.
struct FoodRings: View {
  @Environment(\.redactionReasons) private var redaction
  let food: TodaySnapshot.Food
  let ink: TodayInk
  var size: CGFloat = 94

  var body: some View {
    let hidden = redaction.contains(.privacy)
    let tracks = FoodRingLaps.tracks(size: Double(size))
    Canvas { context, _ in
      draw(&context, track: tracks.outer, amount: food.calories, colour: ink.kcal(food.calories), hidden: hidden)
      draw(&context, track: tracks.inner, amount: food.protein, colour: ink.protein(food.protein), hidden: hidden)
    }
    .frame(width: size, height: size)
    .widgetAccentable()
    .accessibilityHidden(true)
  }

  private func draw(
    _ context: inout GraphicsContext, track: FoodRingLaps.Track, amount: TodaySnapshot.Amount, colour: RingRGB,
    hidden: Bool
  ) {
    let centre = CGPoint(x: size / 2, y: size / 2)
    let radius = CGFloat(track.radius)
    let width = CGFloat(track.width)
    let ring = Path(ellipseIn: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2))
    context.stroke(ring, with: .color(ink.track), lineWidth: width)
    guard !hidden else { return }
    let laps = FoodRingLaps.laps(
      ratio: amount.ringRatio, colour: colour, fade: FitnessPalette.inkRingFade, dark: true)
    func cap(_ end: FoodRingLaps.Cap) {
      let point = ringPoint(centre: centre, radius: radius, angle: end.angle)
      let dot = Path(ellipseIn: CGRect(x: point.x - width / 2, y: point.y - width / 2, width: width, height: width))
      context.fill(dot, with: .color(ink.ring(end.colour)))
    }
    if let start = laps.start { cap(start) }
    for arc in laps.arcs {
      context.stroke(
        ringArc(centre: centre, radius: radius, from: arc.from, to: arc.to), with: .color(ink.ring(arc.colour)),
        lineWidth: width)
    }
    for end in laps.ends { cap(end) }
  }
}

/// An arc of a ring from `from` to `to` degrees clockwise from 12 o'clock.
private func ringArc(centre: CGPoint, radius: CGFloat, from: Double, to: Double) -> Path {
  var path = Path()
  path.addArc(
    center: centre, radius: radius, startAngle: .degrees(from - 90), endAngle: .degrees(to - 90), clockwise: false)
  return path
}

/// The point `angle` degrees clockwise from 12 o'clock on a ring.
private func ringPoint(centre: CGPoint, radius: CGFloat, angle: Double) -> CGPoint {
  let radians = (angle - 90) * Double.pi / 180
  return CGPoint(x: centre.x + radius * CGFloat(cos(radians)), y: centre.y + radius * CGFloat(sin(radians)))
}

/// "626/2750 kcal": the amount in bold, its target and unit muted, with a
/// short mark in its ring's colour. Where iOS redacts private content, the
/// mark takes the track's colour.
struct FoodAmount: View {
  @Environment(\.redactionReasons) private var redaction
  /// How much of the reading shows: the amount with its target and unit in
  /// the usual type, then in smaller type, then without the unit, then the
  /// amount alone.
  enum Fit: CaseIterable { case full, small, target, value }

  let amount: TodaySnapshot.Amount
  let colour: RingRGB
  let ink: TodayInk
  var mark = true
  var fit = Fit.full

  var body: some View {
    let small = fit != .full
    let target = fit == .value ? "" : amount.target.map { "/\($0.whole)" } ?? ""
    let rest = fit == .full || fit == .small ? "\(target) \(amount.unit)" : target
    HStack(alignment: .firstTextBaseline, spacing: 0) {
      if mark {
        Capsule().fill(redaction.contains(.privacy) ? ink.track : ink.ring(colour)).frame(width: 10, height: 4)
          .padding(.trailing, 5)
          .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 3.5 }
          .widgetAccentable()
      }
      Text(amount.value.whole)
        .font((small ? Font.caption2 : Font.caption).weight(.bold)).monospacedDigit()
        .foregroundStyle(ink.text)
      if !rest.isEmpty {
        Text(rest)
          .font(small ? .system(size: 10) : .caption2).monospacedDigit()
          .foregroundStyle(ink.muted)
      }
    }
    .lineLimit(1)
    .fixedSize()
  }
}

/// Calories and protein, each with a bar to its target that fades from a
/// pale start to its ring's colour at the tip, as the Food rings do. Past the
/// target the bar is full; the colour says calories are over. Both read the
/// same way, in the first of `fits` that fits.
struct FoodLines: View {
  let food: TodaySnapshot.Food
  let ink: TodayInk
  var fits: [FoodAmount.Fit] = FoodAmount.Fit.allCases
  var spacing: CGFloat = 8

  var body: some View {
    ViewThatFits(in: .horizontal) {
      ForEach(fits, id: \.self) { fit in
        VStack(alignment: .leading, spacing: spacing) {
          line(food.calories, colour: ink.kcal(food.calories), fit: fit)
          line(food.protein, colour: ink.protein(food.protein), fit: fit)
        }
      }
    }
  }

  private func line(_ amount: TodaySnapshot.Amount, colour: RingRGB, fit: FoodAmount.Fit) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      FoodAmount(amount: amount, colour: colour, ink: ink, mark: false, fit: fit)
      FoodBar(progress: min(amount.ringRatio, 1), colour: colour, ink: ink)
    }
  }
}

/// A bar of progress to a target. Where iOS redacts private content, only the track shows.
struct FoodBar: View {
  @Environment(\.redactionReasons) private var redaction
  let progress: Double
  let colour: RingRGB
  let ink: TodayInk

  var body: some View {
    let shown = redaction.contains(.privacy) ? 0 : progress
    GeometryReader { proxy in
      ZStack(alignment: .leading) {
        Capsule().fill(ink.track)
        if shown > 0 {
          Capsule()
            .fill(ink.fade(colour))
            .frame(width: max(proxy.size.width * shown, proxy.size.height))
            .widgetAccentable()
        }
      }
    }
    .frame(height: 5)
    .accessibilityHidden(true)
  }
}

/// The Home Screen widget's colours: the app's ink card with volt for the day
/// and finished work, and the dark theme's session and Food ring colours,
/// which read on ink. Where iOS tints the widget, as on a tinted Home Screen,
/// text and marks take the system's colours instead.
struct TodayInk {
  let fullColor: Bool

  var text: Color { fullColor ? FitnessPalette.inkForeground : Color.primary }
  var muted: Color { fullColor ? FitnessPalette.inkMuted : Color.secondary }
  var volt: Color { fullColor ? FitnessPalette.volt : Color.primary }
  var track: Color { fullColor ? FitnessPalette.trackDark : Color.primary.opacity(0.2) }
  /// How strongly a planned session's segment shows.
  var faint: Double { fullColor ? 0.3 : 0.25 }

  func session(_ kind: SessionKind) -> Color { fullColor ? FitnessPalette.session(kind, .dark) : Color.primary }

  /// A status circle's colour: volt once done, otherwise the state's colour in the dark theme.
  func status(_ state: PlanState) -> Color {
    guard fullColor else { return Color.primary }
    return state == .done ? FitnessPalette.volt : FitnessPalette.status(state, .dark)
  }

  /// The calorie ring's colour: blue up to the target, rose once over it.
  func kcal(_ amount: TodaySnapshot.Amount) -> RingRGB {
    amount.tone == "missed" ? FitnessPalette.kcalOverDark : FitnessPalette.kcalDark
  }

  /// The protein ring's colour: green, brighter once the target is reached.
  func protein(_ amount: TodaySnapshot.Amount) -> RingRGB {
    amount.tone == "done" ? FitnessPalette.proteinReachedDark : FitnessPalette.proteinDark
  }

  /// A Food ring colour, or the system's colour where iOS tints the widget.
  func ring(_ colour: RingRGB) -> Color { fullColor ? FitnessPalette.colour(colour) : Color.primary }

  /// A bar's fill, fading from a pale start to `colour` at its tip.
  func fade(_ colour: RingRGB) -> LinearGradient {
    let stops = stride(from: 0.0, through: 1.0, by: 0.125).map { fraction in
      Gradient.Stop(
        color: ring(FoodRingLaps.shade(colour: colour, fade: FitnessPalette.inkRingFade, at: fraction)),
        location: fraction)
    }
    return LinearGradient(stops: stops, startPoint: .leading, endPoint: .trailing)
  }
}
