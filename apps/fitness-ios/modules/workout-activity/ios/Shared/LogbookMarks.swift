import SwiftUI

/// The Logbook status circle drawn natively, on the same 16-unit geometry as
/// the app's StatusCircle (logbook-v2 status icon spec). Planned is an empty
/// circle, in progress a dashed one, done has a centre dot, not recorded is
/// struck through, skipped has a bar and a rest day is a dash. `added` puts a
/// plus badge at the top right, knocked out of `surface`. The colour follows
/// the state and never the session; on a volt surface every state is ink.
/// The circle is an image labelled with its state, unless `hidden` says the
/// row's own label already carries it.
struct StatusCircle: View {
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  #if os(watchOS)
  @Environment(\.isLuminanceReduced) private var luminanceReduced
  #endif
  let state: PlanState
  var added = false
  var size: CGFloat = 20
  var onVolt = false
  /// The colour behind the circle, for the added badge's knockout. The card colour when nil.
  var surface: Color?
  /// A colour that replaces the state's, as where the system tints the whole widget.
  var tint: Color?
  /// Turns the in-progress ring once every 8 seconds, unless Reduce Motion is on.
  var turning = false
  var hidden = false
  @State private var turned = false

  var body: some View {
    let color = tint ?? (onVolt ? FitnessPalette.voltForeground : FitnessPalette.status(state, scheme))
    let unit = size / 16
    ZStack {
      switch state {
      case .rest:
        MarkShape(mark: .rest).stroke(color, style: line(1.75 * unit))
      case .inProgress:
        Circle()
          .stroke(color, style: StrokeStyle(lineWidth: 1.75 * unit, lineCap: .butt, dash: [2.6 * unit, 2.31 * unit]))
          .frame(width: 12.5 * unit, height: 12.5 * unit)
          .rotationEffect(.degrees(turned ? 360 : 0))
          .animation(turned ? .linear(duration: 8).repeatForever(autoreverses: false) : nil, value: turned)
      default:
        Circle().stroke(color, lineWidth: 1.5 * unit).frame(width: 12.5 * unit, height: 12.5 * unit)
        switch state {
        case .done: Circle().fill(color).frame(width: 6 * unit, height: 6 * unit)
        case .notRecorded: MarkShape(mark: .slash).stroke(color, style: line(1.5 * unit))
        case .skipped: MarkShape(mark: .bar).stroke(color, style: line(1.5 * unit))
        default: EmptyView()
        }
      }
      if added {
        Circle()
          .fill(surface ?? (onVolt ? FitnessPalette.volt : FitnessPalette.card(scheme)))
          .frame(width: 6.8 * unit, height: 6.8 * unit)
          .position(x: 13.4 * unit, y: 2.6 * unit)
        MarkShape(mark: .plus).stroke(color, style: line(1.35 * unit))
      }
    }
    .frame(width: size, height: size)
    // The ring stops at once when Reduce Motion turns on, and turns again when it's off.
    .task(id: spinning) { turned = spinning }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(state.label(added: added))
    .accessibilityAddTraits(.isImage)
    .accessibilityHidden(hidden)
  }

  private var spinning: Bool {
    #if os(watchOS)
    turning && state == .inProgress && !reduceMotion && !luminanceReduced
    #else
    turning && state == .inProgress && !reduceMotion
    #endif
  }

  private func line(_ width: CGFloat) -> StrokeStyle {
    StrokeStyle(lineWidth: width, lineCap: .round)
  }
}

/// The strokes inside the status circle, in its 16-unit box.
private struct MarkShape: Shape {
  enum Mark { case slash, bar, rest, plus }
  let mark: Mark

  func path(in rect: CGRect) -> Path {
    var path = Path()
    switch mark {
    case .slash:
      path.move(to: CGPoint(x: 3.6, y: 12.4))
      path.addLine(to: CGPoint(x: 12.4, y: 3.6))
    case .bar:
      path.move(to: CGPoint(x: 5, y: 8))
      path.addLine(to: CGPoint(x: 11, y: 8))
    case .rest:
      path.move(to: CGPoint(x: 5.25, y: 8))
      path.addLine(to: CGPoint(x: 10.75, y: 8))
    case .plus:
      path.move(to: CGPoint(x: 13.4, y: 0.9))
      path.addLine(to: CGPoint(x: 13.4, y: 4.3))
      path.move(to: CGPoint(x: 11.7, y: 2.6))
      path.addLine(to: CGPoint(x: 15.1, y: 2.6))
    }
    return path.applying(CGAffineTransform(scaleX: rect.width / 16, y: rect.height / 16))
  }
}

/// A session's colour on its own: a small rounded square beside the
/// session's name, or a 4-point bar beside a title. It carries no letter or
/// icon, so VoiceOver skips it; the name beside it says the session.
struct SessionSwatch: View {
  enum Size {
    /// 8, 10 or 12 points square.
    case xs, sm, md
    /// A 4-point vertical bar of this height, or as tall as its row when nil.
    case bar(CGFloat?)
  }

  @Environment(\.colorScheme) private var scheme
  let kind: SessionKind
  var size: Size = .sm
  /// A colour that replaces the session's, as where the system tints the whole widget.
  var tint: Color?

  var body: some View {
    RoundedRectangle(cornerRadius: corner, style: .continuous)
      .fill(tint ?? FitnessPalette.session(kind, scheme))
      .frame(width: width, height: height)
      .frame(maxHeight: height == nil ? .infinity : nil)
      .accessibilityHidden(true)
  }

  private var width: CGFloat {
    switch size {
    case .xs: return 8
    case .sm: return 10
    case .md: return 12
    case .bar: return 4
    }
  }

  /// The height, or nil for a bar as tall as its row.
  private var height: CGFloat? {
    if case .bar(let height) = size { return height }
    return width
  }

  private var corner: CGFloat {
    switch size {
    case .xs, .bar: return 2
    case .sm, .md: return 3
    }
  }
}
