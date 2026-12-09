import Charts
import SwiftUI

/// The charts' state, shared by the SwiftUI view and the touch handling in `RunChartsView`.
final class RunChartsModel: ObservableObject {
  @Published var spec = RunChartsSpec()
  @Published var mode: RunChartsMode = .pace
  @Published var selected: Int?
  /// Where Swift Charts put the plot, read through `chartOverlay`: the plot's left and right edges in the
  /// view and the x values at them, so a touch maps to the run the way the marks were drawn.
  var plotX: RunPlotSpan?

  /// The x value under a point `x` across the view, or nil before the charts are laid out.
  func value(atX x: CGFloat) -> Double? { plotX?.value(atX: x) }
}

private func themed(_ value: UIColor?, _ fallback: Color) -> Color {
  value.map { Color(uiColor: $0) } ?? fallback
}

/// A point that has a value for one measure, with its index in the run.
private struct Plotted: Identifiable {
  let id: Int
  let x: Double
  let y: Double
}

/// Pace, heart rate and cadence over the run, with elevation as terrain behind pace and heart
/// rate, step bands on the pace layer, and one cursor through every chart.
struct RunChartsBody: View {
  @ObservedObject var model: RunChartsModel

  private var spec: RunChartsSpec { model.spec }
  private var colors: RunChartColors { model.spec.colors }
  private var heights: RunChartHeights { model.spec.heights }

  var body: some View {
    GeometryReader { geometry in
      let panels = RunChartsLayout.panels(spec, mode: model.mode, width: geometry.size.width)
      ZStack(alignment: .topLeading) {
        ForEach(Array(panels.enumerated()), id: \.offset) { _, panel in
          header(panel.kind)
            .frame(width: geometry.size.width, height: CGFloat(heights.header), alignment: .top)
            .offset(y: panel.plot.minY - CGFloat(heights.header))
          plot(panel, width: geometry.size.width)
            .frame(width: geometry.size.width, height: panel.plot.height, alignment: .topLeading)
            .offset(y: panel.plot.minY)
        }
        if let last = panels.last {
          axis(plot: last.plot, width: geometry.size.width)
            .offset(y: last.plot.maxY + 4)
        }
      }
      .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
    }
  }

  // MARK: Colours

  private var text: Color { themed(colors.text, .primary) }
  private var muted: Color { themed(colors.muted, .secondary) }
  private var card: Color { themed(colors.card, Color(uiColor: .systemBackground)) }
  private var paceColor: Color { themed(colors.pace, .accentColor) }
  private var cadenceColor: Color { themed(colors.cadence, .gray) }
  private var elevationColor: Color { themed(colors.elevation, .gray) }
  private var gridColor: Color { themed(colors.grid, Color(uiColor: .separator)) }

  /// Zone 1 to 5 as 0 to 4, or nil when heart rate takes one colour.
  private func zone(_ bpm: Double) -> Int? {
    guard !spec.zoneStarts.isEmpty, colors.zones.count >= spec.zoneStarts.count else { return nil }
    return spec.zoneStarts.lastIndex { bpm >= $0 } ?? 0
  }

  private func zoneColor(_ zone: Int?) -> Color {
    zone.map { Color(uiColor: colors.zones[$0]) } ?? themed(colors.heartRate, .red)
  }

  private func zoneColor(_ bpm: Double) -> Color { zoneColor(zone(bpm)) }

  // MARK: Data

  private func plotted(_ value: (RunChartPoint) -> Double?) -> [Plotted] {
    spec.points.enumerated().compactMap { index, point in value(point).map { Plotted(id: index, x: point.x, y: $0) } }
  }

  private var selectedPoint: RunChartPoint? {
    model.selected.flatMap { spec.points.indices.contains($0) ? spec.points[$0] : nil }
  }

  /// Heart rate's colour along the run: each stretch in its zone's colour, with hard edges between zones.
  private func zoneGradient(_ points: [Plotted], opacity: Double) -> LinearGradient {
    guard let first = points.first, let last = points.last, last.x > first.x, !spec.zoneStarts.isEmpty else {
      let color = themed(colors.heartRate, .red).opacity(opacity)
      return LinearGradient(colors: [color, color], startPoint: .leading, endPoint: .trailing)
    }
    let span = last.x - first.x
    var stops: [Gradient.Stop] = []
    var start = 0.0
    for index in points.indices {
      let current = zone(points[index].y)
      let color = zoneColor(current).opacity(opacity)
      if index + 1 == points.count {
        stops.append(.init(color: color, location: start))
        stops.append(.init(color: color, location: 1))
      } else if zone(points[index + 1].y) != current {
        let edge = ((points[index].x + points[index + 1].x) / 2 - first.x) / span
        stops.append(.init(color: color, location: start))
        stops.append(.init(color: color, location: edge))
        start = edge
      }
    }
    return LinearGradient(stops: stops, startPoint: .leading, endPoint: .trailing)
  }

  private func fade(_ color: Color, _ top: Double, _ bottom: Double) -> LinearGradient {
    LinearGradient(colors: [color.opacity(top), color.opacity(bottom)], startPoint: .top, endPoint: .bottom)
  }

  // MARK: Charts

  @ViewBuilder private func plot(_ panel: RunChartPanel, width: CGFloat) -> some View {
    let size = panel.plot.size
    let left = panel.plot.minX
    ZStack(alignment: .topLeading) {
      Group {
        switch panel.kind {
        case .pace:
          elevationLayer(height: size.height)
          paceLayer(fill: true, rule: true)
            .chartOverlay { proxy in locate(proxy, left: left) }
        case .heartRate:
          elevationLayer(height: size.height)
          heartRateLayer(fill: true, rule: true, scale: RunChartsLayout.heartRate(spec))
            .chartOverlay { proxy in locate(proxy, left: left) }
        case .both:
          elevationLayer(height: size.height)
          paceLayer(fill: true, rule: false)
          heartRateLayer(fill: false, rule: true, scale: RunChartsLayout.heartRate(spec))
            .chartOverlay { proxy in locate(proxy, left: left) }
        case .cadence:
          cadenceLayer
            .chartOverlay { proxy in locate(proxy, left: left) }
        }
      }
      .frame(width: size.width, height: size.height)
      .offset(x: left)
      labels(panel, width: width)
    }
  }

  /// Records where Swift Charts drew the plot, so `RunChartsView` maps a touch through the same scale.
  /// Every chart shares one x scale and width, so each chart writes the same values.
  private func locate(_ proxy: ChartProxy, left: CGFloat) -> some View {
    GeometryReader { geometry in
      record(proxy, frame: plotFrame(proxy, geometry), left: left)
    }
  }

  /// Keeps the plot's span on the model for touches; it isn't published, so the view doesn't redraw.
  private func record(_ proxy: ChartProxy, frame: CGRect, left: CGFloat) -> Color {
    if let low: Double = proxy.value(atX: 0), let high: Double = proxy.value(atX: frame.width) {
      model.plotX = RunPlotSpan(minX: left + frame.minX, maxX: left + frame.maxX, low: low, high: high)
    }
    return .clear
  }

  private func plotFrame(_ proxy: ChartProxy, _ geometry: GeometryProxy) -> CGRect {
    if #available(iOS 17, *) {
      return proxy.plotFrame.map { geometry[$0] } ?? CGRect(origin: .zero, size: geometry.size)
    }
    return geometry[proxy.plotAreaFrame]
  }

  /// Faster is higher, so pace plots as minus seconds a kilometre.
  private func paceLayer(fill: Bool, rule: Bool) -> some View {
    let scale = RunChartsLayout.pace(spec)
    let points = plotted(\.pace)
    let cursor = selectedPoint
    return Chart {
      ForEach(Array(spec.bands.enumerated()), id: \.offset) { _, band in
        if let fast = band.fast, let slow = band.slow {
          RectangleMark(
            xStart: .value("From", band.from), xEnd: .value("To", band.to),
            yStart: .value("Slowest", -scale.high), yEnd: .value("Fastest", -scale.low)
          )
          .foregroundStyle(paceColor.opacity(0.06))
          RectangleMark(
            xStart: .value("From", band.from), xEnd: .value("To", band.to),
            yStart: .value("Slow", -slow), yEnd: .value("Fast", -fast)
          )
          .foregroundStyle(paceColor.opacity(0.14))
        }
      }
      if fill {
        ForEach(points) { point in
          AreaMark(x: .value("X", point.x), yStart: .value("Base", -scale.high), yEnd: .value("Pace", -point.y))
            .foregroundStyle(fade(paceColor, 0.26, 0.02))
        }
      }
      ForEach(points) { point in
        LineMark(x: .value("X", point.x), y: .value("Pace", -point.y))
          .foregroundStyle(paceColor)
          .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
      }
      if let average = spec.paceAverage {
        RuleMark(y: .value("Average", -average))
          .foregroundStyle(text.opacity(0.45))
          .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
      }
      if let cursor {
        if rule {
          RuleMark(x: .value("Selected", cursor.x)).foregroundStyle(themed(colors.cursor, .primary)).lineStyle(StrokeStyle(lineWidth: 1.25))
        }
        if let pace = cursor.pace {
          PointMark(x: .value("X", cursor.x), y: .value("Pace", -pace)).foregroundStyle(card).symbolSize(123)
          PointMark(x: .value("X", cursor.x), y: .value("Pace", -pace)).foregroundStyle(paceColor).symbolSize(44)
        }
      }
    }
    .chartXScale(domain: 0...max(spec.end, 0.001))
    .chartYScale(domain: -scale.high...(-scale.low))
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartLegend(.hidden)
  }

  private func heartRateLayer(fill: Bool, rule: Bool, scale: RunChartScale) -> some View {
    let points = plotted(\.hr)
    let cursor = selectedPoint
    return Chart {
      if fill {
        ForEach(points) { point in
          AreaMark(x: .value("X", point.x), yStart: .value("Base", scale.low), yEnd: .value("Heart rate", point.y))
            .foregroundStyle(zoneGradient(points, opacity: 0.2))
        }
      }
      ForEach(points) { point in
        LineMark(x: .value("X", point.x), y: .value("Heart rate", point.y))
          .foregroundStyle(zoneGradient(points, opacity: 1))
          .lineStyle(StrokeStyle(lineWidth: fill ? 2 : 2.25, lineCap: .round, lineJoin: .round))
      }
      if let average = spec.heartRateAverage {
        if fill {
          RuleMark(y: .value("Average", average))
            .foregroundStyle(text.opacity(0.45))
            .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
        } else {
          // Over pace, heart rate's average is a short mark at the right axis, beside its pill.
          RuleMark(xStart: .value("From", max(0, spec.end * (1 - 10 / 300))), xEnd: .value("To", spec.end), y: .value("Average", average))
            .foregroundStyle(text.opacity(0.6))
            .lineStyle(StrokeStyle(lineWidth: 1.5))
        }
      }
      if let cursor {
        if rule {
          RuleMark(x: .value("Selected", cursor.x)).foregroundStyle(themed(colors.cursor, .primary)).lineStyle(StrokeStyle(lineWidth: 1.25))
        }
        if let hr = cursor.hr {
          PointMark(x: .value("X", cursor.x), y: .value("Heart rate", hr)).foregroundStyle(card).symbolSize(123)
          PointMark(x: .value("X", cursor.x), y: .value("Heart rate", hr)).foregroundStyle(zoneColor(hr)).symbolSize(44)
        }
      }
    }
    .chartXScale(domain: 0...max(spec.end, 0.001))
    .chartYScale(domain: scale.low...scale.high)
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartLegend(.hidden)
  }

  /// Grey terrain in the lower part of the plot, on its own scale.
  @ViewBuilder private func elevationLayer(height: CGFloat) -> some View {
    if let elevation = RunChartsLayout.elevation(spec) {
      let points = plotted(\.el)
      let cursor = selectedPoint
      Chart {
        ForEach(points) { point in
          AreaMark(x: .value("X", point.x), yStart: .value("Base", elevation.scale.low), yEnd: .value("Elevation", point.y))
            .foregroundStyle(fade(elevationColor, 0.24, 0.08))
        }
        ForEach(points) { point in
          LineMark(x: .value("X", point.x), y: .value("Elevation", point.y))
            .foregroundStyle(elevationColor.opacity(0.4))
            .lineStyle(StrokeStyle(lineWidth: 1.25, lineJoin: .round))
        }
        if let cursor, let el = cursor.el {
          PointMark(x: .value("X", cursor.x), y: .value("Elevation", el)).foregroundStyle(card).symbolSize(71)
          PointMark(x: .value("X", cursor.x), y: .value("Elevation", el)).foregroundStyle(elevationColor).symbolSize(16)
        }
      }
      .chartXScale(domain: 0...max(spec.end, 0.001))
      .chartYScale(domain: elevation.scale.low...elevation.scale.high)
      .chartXAxis(.hidden)
      .chartYAxis(.hidden)
      .chartLegend(.hidden)
    }
  }

  private var cadenceLayer: some View {
    let scale = RunChartsLayout.cadence(spec)
    let points = plotted(\.cad)
    let cursor = selectedPoint
    return Chart {
      ForEach(points) { point in
        AreaMark(x: .value("X", point.x), yStart: .value("Base", scale.low), yEnd: .value("Cadence", point.y))
          .foregroundStyle(fade(cadenceColor, 0.26, 0))
      }
      ForEach(points) { point in
        LineMark(x: .value("X", point.x), y: .value("Cadence", point.y))
          .foregroundStyle(cadenceColor)
          .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
      }
      if let average = spec.cadenceAverage {
        RuleMark(y: .value("Average", average))
          .foregroundStyle(text.opacity(0.45))
          .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
      }
      if let cursor {
        RuleMark(x: .value("Selected", cursor.x)).foregroundStyle(themed(colors.cursor, .primary)).lineStyle(StrokeStyle(lineWidth: 1.25))
        if let cad = cursor.cad {
          PointMark(x: .value("X", cursor.x), y: .value("Cadence", cad)).foregroundStyle(card).symbolSize(123)
          PointMark(x: .value("X", cursor.x), y: .value("Cadence", cad)).foregroundStyle(cadenceColor).symbolSize(44)
        }
      }
    }
    .chartXScale(domain: 0...max(spec.end, 0.001))
    .chartYScale(domain: scale.low...scale.high)
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartLegend(.hidden)
  }

  // MARK: Labels

  /// A text size grown with Larger Text, as far as the heights allow.
  private func sized(_ size: CGFloat) -> CGFloat { size * CGFloat(max(1, heights.textScale)) }

  private func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
    .system(size: sized(size), weight: weight, design: .monospaced)
  }

  private func paceText(_ seconds: Double) -> String {
    let whole = Int(seconds.rounded())
    return String(format: "%d:%02d", whole / 60, whole % 60)
  }

  private func pill(_ label: String, at point: CGPoint, width: CGFloat) -> some View {
    Text(label)
      .font(mono(9.5, .semibold))
      .foregroundStyle(card)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .frame(width: width, height: 16)
      .background(RoundedRectangle(cornerRadius: 4, style: .continuous).fill(text))
      .position(point)
  }

  private func label(_ value: String, x: CGFloat, y: CGFloat, alignment: Alignment, opacity: Double = 1) -> some View {
    Text(value)
      .font(mono(10))
      .foregroundStyle(muted.opacity(opacity))
      .lineLimit(1)
      .fixedSize()
      .frame(width: 60, alignment: alignment)
      .position(x: alignment == .trailing ? x - 30 : x + 30, y: y)
  }

  /// The axes' labels, the average pills and, overlaid, the inline elevation range.
  @ViewBuilder private func labels(_ panel: RunChartPanel, width: CGFloat) -> some View {
    let plot = panel.plot
    let height = plot.height
    let leftEdge = plot.minX - 6
    let rightEdge = plot.maxX + 6
    let pillWidth = CGFloat(heights.left) - 4
    ZStack(alignment: .topLeading) {
      switch panel.kind {
      case .pace, .both:
        let scale = RunChartsLayout.pace(spec, height: Double(height), textScale: heights.textScale)
        let averageY = spec.paceAverage.map { scale.yDown($0, height: height) }
        ForEach(scale.ticks, id: \.self) { tick in
          let y = scale.yDown(tick, height: height)
          gridline(y: y, plot: plot)
          if abs(y - (averageY ?? -99)) >= 13 {
            label(paceText(tick), x: leftEdge, y: y, alignment: .trailing)
          }
        }
        if let average = spec.paceAverage, let y = averageY {
          pill(paceText(average), at: CGPoint(x: plot.minX - pillWidth / 2 - 3, y: y), width: pillWidth)
        }
        if panel.kind == .both {
          let hr = RunChartsLayout.heartRate(spec)
          let hrAverageY = spec.heartRateAverage.map { hr.y($0, height: height) }
          ForEach(hr.ticks, id: \.self) { tick in
            let y = hr.y(tick, height: height)
            if abs(y - (hrAverageY ?? -99)) >= 13 {
              label("\(Int(tick))", x: rightEdge, y: y, alignment: .leading)
            }
          }
          if let average = spec.heartRateAverage, let y = hrAverageY {
            let width = min(pillWidth, CGFloat(heights.right) - 2)
            pill("\(Int(average.rounded()))", at: CGPoint(x: plot.maxX + 2 + width / 2, y: y), width: width)
          }
          if !spec.text.elevationRange.isEmpty, RunChartsLayout.elevation(spec) != nil {
            Text(spec.text.elevationRange)
              .font(mono(9))
              .foregroundStyle(muted)
              .lineLimit(1)
              .frame(width: plot.width - 12, alignment: .leading)
              .position(x: plot.midX, y: height - 9)
          }
        }
      case .heartRate:
        let scale = RunChartsLayout.heartRate(spec)
        let averageY = spec.heartRateAverage.map { scale.y($0, height: height) }
        ForEach(scale.ticks, id: \.self) { tick in
          let y = scale.y(tick, height: height)
          gridline(y: y, plot: plot)
          if abs(y - (averageY ?? -99)) >= 13 {
            label("\(Int(tick))", x: leftEdge, y: y, alignment: .trailing)
          }
        }
        if let average = spec.heartRateAverage, let y = averageY {
          pill("\(Int(average.rounded()))", at: CGPoint(x: plot.minX - pillWidth / 2 - 3, y: y), width: pillWidth)
        }
      case .cadence:
        let scale = RunChartsLayout.cadence(spec)
        let averageY = spec.cadenceAverage.map { scale.y($0, height: height) }
        ForEach(scale.ticks, id: \.self) { tick in
          let y = scale.y(tick, height: height)
          gridline(y: y, plot: plot)
          if abs(y - (averageY ?? -99)) >= 13 {
            label("\(Int(tick))", x: leftEdge, y: y, alignment: .trailing)
          }
        }
        if let average = spec.cadenceAverage, let y = averageY {
          pill("\(Int(average.rounded()))", at: CGPoint(x: plot.minX - pillWidth / 2 - 3, y: y), width: pillWidth)
        }
      }
    }
    .frame(width: width, height: height, alignment: .topLeading)
    .allowsHitTesting(false)
  }

  private func gridline(y: CGFloat, plot: CGRect) -> some View {
    Rectangle()
      .fill(gridColor)
      .frame(width: plot.width, height: 1)
      .position(x: plot.midX, y: y)
      .zIndex(-1)
  }

  private func key(_ glyph: some View, _ title: String) -> some View {
    HStack(spacing: 6) {
      glyph
      Text(title).font(.system(size: sized(11))).foregroundStyle(muted).lineLimit(1)
    }
  }

  private func areaGlyph(_ color: Color) -> some View {
    RoundedRectangle(cornerRadius: 2, style: .continuous)
      .fill(color.opacity(0.28))
      .overlay(alignment: .top) { Rectangle().fill(color).frame(height: 2) }
      .clipShape(RoundedRectangle(cornerRadius: 2, style: .continuous))
      .frame(width: 14, height: 10)
  }

  private var heartRateGlyph: some View {
    let zones = colors.zones.map { Color(uiColor: $0) }
    let colors = zones.count >= 5 ? [zones[2], zones[3], zones[4]] : [themed(self.colors.heartRate, .red)]
    return Capsule()
      .fill(LinearGradient(colors: colors.count > 1 ? colors : colors + colors, startPoint: .leading, endPoint: .trailing))
      .frame(width: 14, height: 2)
  }

  private var elevationGlyph: some View {
    RoundedRectangle(cornerRadius: 3, style: .continuous).fill(elevationColor.opacity(0.3)).frame(width: 14, height: 10)
  }

  private func header(_ kind: RunChartPanel.Kind) -> some View {
    let copy = spec.text
    let hasElevation = RunChartsLayout.elevation(spec) != nil
    return HStack(alignment: .firstTextBaseline, spacing: 10) {
      Text(
        {
          switch kind {
          case .pace: return copy.pace
          case .heartRate: return copy.heartRate
          case .both: return copy.both
          case .cadence: return copy.cadence
          }
        }().uppercased()
      )
      .font(.system(size: sized(11), weight: .bold))
      .tracking(1.4)
      .foregroundStyle(muted)
      .lineLimit(1)
      .layoutPriority(1)
      Spacer(minLength: 4)
      if let point = selectedPoint {
        reading(kind, point)
      } else {
        keys(kind, hasElevation: hasElevation)
      }
    }
    .accessibilityHidden(true)
  }

  /// Whole kilometres (or minutes) with small ticks, and the run's end at the right edge.
  private func axis(plot: CGRect, width: CGFloat) -> some View {
    let end = spec.end
    let distance = spec.axis == "distance"
    let step: Double = distance ? (end > 12 ? 5 : 1) : (end > 60 ? 15 : 5)
    let ticks = end > 0 ? stride(from: 0.0, to: end, by: step).map { $0 } : []
    let x = { (value: Double) in plot.minX + plot.width * CGFloat(value / max(end, 0.001)) }
    let unit = distance ? spec.text.kilometres : spec.text.minutes
    let endFigure = distance ? String(format: "%.2f", end) : "\(Int(end.rounded()))"
    let (shown, unitOnEnd) = RunChartsLayout.axisMarks(
      ticks, end: end, width: Double(plot.width), text: (endFigure, unit), textScale: heights.textScale)
    let endLabel = endFigure + (unitOnEnd ? " \(unit)" : "")
    return ZStack(alignment: .topLeading) {
      Rectangle().fill(themed(colors.axis, gridColor)).frame(width: plot.width, height: 1).position(x: plot.midX, y: 0.5)
      ForEach(ticks, id: \.self) { tick in
        Rectangle().fill(themed(colors.axis, gridColor)).frame(width: 1, height: 4).position(x: x(tick), y: 2)
      }
      ForEach(Array(shown.enumerated()), id: \.offset) { index, tick in
        Text(index == shown.count - 1 && !unitOnEnd ? "\(Int(tick)) \(unit)" : "\(Int(tick))")
          .font(mono(10))
          .foregroundStyle(muted)
          .fixedSize()
          .frame(width: 60, alignment: tick == 0 ? .leading : .center)
          .position(x: tick == 0 ? x(tick) + 30 : x(tick), y: 11)
      }
      Text(endLabel)
        .font(mono(10))
        .foregroundStyle(muted)
        .fixedSize()
        .frame(width: 80, alignment: .trailing)
        .position(x: x(end) - 40, y: 11)
      if let point = selectedPoint {
        let cursor = cursorText(point)
        // Monospaced, so the width follows the character count; the pill stays over the plot.
        let pillWidth = CGFloat(cursor.count) * sized(6.1) + 12
        let middle = min(max(x(point.x), plot.minX + pillWidth / 2), plot.maxX - pillWidth / 2)
        Text(cursor)
          .font(mono(10, .semibold))
          .foregroundStyle(card)
          .lineLimit(1)
          .fixedSize()
          .frame(width: pillWidth, height: 16)
          .background(RoundedRectangle(cornerRadius: 4, style: .continuous).fill(text))
          .position(x: middle, y: 11)
      }
    }
    .frame(width: width, height: CGFloat(heights.axis), alignment: .topLeading)
    .accessibilityHidden(true)
  }
}

/// The header keys and the selected moment's readings.
extension RunChartsBody {
  /// What a chart's key says it plots, with nothing selected.
  private func keys(_ kind: RunChartPanel.Kind, hasElevation: Bool) -> some View {
    let copy = spec.text
    return HStack(spacing: 12) {
      switch kind {
      case .pace:
        key(areaGlyph(paceColor), copy.paceKey)
        if hasElevation { key(elevationGlyph, copy.elevation) }
      case .heartRate:
        key(heartRateGlyph, copy.heartRateKey)
        if hasElevation { key(elevationGlyph, copy.elevation) }
      case .both:
        key(areaGlyph(paceColor), copy.bothPaceKey)
        key(heartRateGlyph, copy.bothHeartRateKey)
      case .cadence:
        key(areaGlyph(cadenceColor), copy.cadenceKey)
      }
    }
    .minimumScaleFactor(0.75)
  }

  /// The selected moment's value for a chart, in its header where the key was.
  private func reading(_ kind: RunChartPanel.Kind, _ point: RunChartPoint) -> some View {
    let pace = point.pace.map { paceText($0) + " /km" }
    let elevation = point.el.map { "\(Int($0.rounded())) m" }
    let heartRate = point.hr.map { "\(Int($0.rounded())) bpm" }
    return HStack(spacing: 6) {
      switch kind {
      case .pace:
        readingText([pace ?? "–", elevation].compactMap { $0 }.joined(separator: " · "))
      case .heartRate, .both:
        if kind == .both { readingText(pace ?? "–") }
        if let hr = point.hr {
          Circle().fill(zoneColor(hr)).frame(width: sized(8), height: sized(8))
          // The zone also reads as text, so it doesn't rely on the dot's colour.
          if let zone = RunChartsLayout.zone(spec, bpm: hr) {
            readingText(RunChartsSpeech.fill(spec.text.zoneLabel, "\(zone)"))
          }
        }
        // Without a pace chart, heart rate's header also gives the elevation behind it.
        let paceShown = spec.points.contains { $0.pace != nil }
        readingText([heartRate ?? "–", paceShown ? nil : elevation].compactMap { $0 }.joined(separator: " · "))
      case .cadence:
        // Cadence alone also gives the elevation that no other chart shows.
        let onlyCadence = !spec.points.contains { $0.pace != nil || $0.hr != nil }
        readingText(
          [point.cad.map { "\(Int($0.rounded())) spm" } ?? "–", onlyCadence ? elevation : nil].compactMap { $0 }
            .joined(separator: " · "))
      }
    }
    .minimumScaleFactor(0.75)
  }

  private func readingText(_ value: String) -> some View {
    Text(value).font(mono(12, .semibold)).foregroundStyle(text).lineLimit(1)
  }

  /// The selected moment's distance and moving time, as the cursor pill on the x axis.
  private func cursorText(_ point: RunChartPoint) -> String {
    let seconds = Int(point.t.rounded())
    let time =
      seconds >= 3600
      ? String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
      : String(format: "%d:%02d", seconds / 60, seconds % 60)
    // The recorded distance when there is one, even on a time axis.
    guard let km = point.m.map({ $0 / 1000 }) ?? (spec.axis == "distance" ? point.x : nil) else { return time }
    return String(format: "%.2f %@ · %@", km, spec.text.kilometres, time)
  }
}
