import CoreGraphics
import Foundation

/// One chart in the stack: what it plots and where it sits in the view.
struct RunChartPanel: Equatable {
  enum Kind: Equatable {
    case pace
    case heartRate
    case both
    case cadence
  }

  let kind: Kind
  /// The plot's frame in the view, without its title row.
  let plot: CGRect
}

/// A value range with its gridline values.
struct RunChartScale: Equatable {
  let low: Double
  let high: Double
  let ticks: [Double]

  /// A position from the top of a plot `height` points tall; higher values sit higher.
  func y(_ value: Double, height: CGFloat) -> CGFloat {
    guard high > low else { return height / 2 }
    return height * CGFloat(1 - (value - low) / (high - low))
  }

  /// A position from the top where lower values sit higher, as faster paces do.
  func yDown(_ value: Double, height: CGFloat) -> CGFloat {
    guard high > low else { return height / 2 }
    return height * CGFloat((value - low) / (high - low))
  }
}

/// Elevation's scale, with the run's lowest and highest points.
struct RunChartElevation: Equatable {
  let scale: RunChartScale
  let low: Double
  let high: Double
}

/// Where the plot sits across the view and the run's x values at its edges.
struct RunPlotSpan: Equatable {
  let minX: CGFloat
  let maxX: CGFloat
  let low: Double
  let high: Double

  /// The x value under a point `x` across the view.
  func value(atX x: CGFloat) -> Double? {
    guard maxX > minX else { return nil }
    return low + Double((x - minX) / (maxX - minX)) * (high - low)
  }
}

/// Where everything sits: the scales, the panels for a layout, and which point a touch picks.
enum RunChartsLayout {
  /// The charts for a layout, top to bottom, each with the plot's frame in a view `width` wide.
  static func panels(_ spec: RunChartsSpec, mode: RunChartsMode, width: CGFloat) -> [RunChartPanel] {
    let heights = spec.heights
    let hasPace = spec.points.contains { $0.pace != nil }
    let hasHeartRate = spec.points.contains { $0.hr != nil }
    let hasCadence = spec.points.contains { $0.cad != nil }
    var kinds: [RunChartPanel.Kind]
    switch mode {
    case .both where hasPace && hasHeartRate: kinds = [.both]
    case .heartRate: kinds = [.heartRate, .pace]
    default: kinds = [.pace, .heartRate]
    }
    kinds = kinds.filter { kind in
      switch kind {
      case .pace: return hasPace
      case .heartRate: return hasHeartRate
      default: return true
      }
    }
    if hasCadence { kinds.append(.cadence) }
    var top: CGFloat = 0
    let plotWidth = max(0, width - CGFloat(heights.left + heights.right))
    return kinds.enumerated().map { index, kind in
      if index > 0 { top += CGFloat(heights.gap) }
      top += CGFloat(heights.header)
      let height = CGFloat(height(of: kind, heights))
      let panel = RunChartPanel(kind: kind, plot: CGRect(x: CGFloat(heights.left), y: top, width: plotWidth, height: height))
      top += height
      return panel
    }
  }

  static func height(of kind: RunChartPanel.Kind, _ heights: RunChartHeights) -> Double {
    switch kind {
    case .pace: return heights.pace
    case .heartRate: return heights.heartRate
    case .both: return heights.both
    case .cadence: return heights.cadence
    }
  }

  /// Pace in seconds a kilometre, padded, with a gridline each minute (or half minute on a narrow range).
  /// The range holds every recorded pace, both ends of each step's target and the average, so a
  /// target band and the average guide always show. On a wide range the gridlines spread out to
  /// 2, 5 or 10 minutes, so labels of the given text scale stay apart on a plot `height` tall.
  static func pace(_ spec: RunChartsSpec, height: Double = 160, textScale: Double = 1) -> RunChartScale {
    let paces =
      spec.points.compactMap(\.pace) + spec.bands.compactMap(\.fast) + spec.bands.compactMap(\.slow)
      + (spec.paceAverage.map { [$0] } ?? [])
    guard let fastest = paces.min(), let slowest = paces.max() else {
      return RunChartScale(low: 240, high: 480, ticks: [300, 360, 420])
    }
    let pad = max(8, (slowest - fastest) * 0.06)
    let low = fastest - pad
    let high = slowest + pad
    let spacing = labelSpacing * max(1, textScale)
    let fits = { (step: Double) in step / (high - low) * height >= spacing }
    let steps: [Double] = high - low < 150 ? [30, 60] : [60, 120, 300, 600]
    let step = steps.first(where: fits) ?? 600
    let ticks = stride(from: (low / step).rounded(.up) * step, through: high, by: step).map { $0 }
    return RunChartScale(low: low, high: high, ticks: ticks)
  }

  /// The whole marks the x axis labels, and whether the unit goes on the end figure. A mark that
  /// would touch a neighbour or the end figure gives way, measured at the text scale. The unit sits
  /// on the last mark, or on the end figure when that mark has no room for it. The axis is `width`
  /// points long.
  static func axisMarks(
    _ ticks: [Double], end: Double, width: Double, text: (end: String, unit: String), textScale: Double
  ) -> (shown: [Double], unitOnEnd: Bool) {
    let (endFigure, unit) = text
    let x = { (value: Double) in width * value / max(end, 0.001) }
    let scale = max(1, textScale)
    let gap = 6 * scale
    let textWidth = { (text: String) in Double(text.count) * 6.2 * scale }
    let leftEdge = { (tick: Double, width: Double) in tick == 0 ? x(tick) : x(tick) - width / 2 }
    func fit(unitOnEnd: Bool) -> [Double] {
      let endLeft = x(end) - textWidth(endFigure + (unitOnEnd ? " \(unit)" : ""))
      var kept: [Double] = []
      var right = -Double.infinity
      for tick in ticks {
        let tickWidth = textWidth("\(Int(tick))")
        let left = leftEdge(tick, tickWidth)
        guard left >= right + gap, left + tickWidth + gap <= endLeft else { continue }
        kept.append(tick)
        right = left + tickWidth
      }
      return kept
    }
    let marks = fit(unitOnEnd: false)
    guard let last = marks.last else { return ([], true) }
    // With its unit, the last mark is wider: it still has to clear both neighbours.
    let lastWidth = textWidth("\(Int(last)) \(unit)")
    let lastLeft = leftEdge(last, lastWidth)
    let previousRight = marks.dropLast().last.map { leftEdge($0, textWidth("\(Int($0))")) + textWidth("\(Int($0))") }
    let clearsPrevious = previousRight.map { lastLeft >= $0 + gap } ?? true
    if clearsPrevious, lastLeft + lastWidth + gap <= x(end) - textWidth(endFigure) { return (marks, false) }
    return (fit(unitOnEnd: true), true)
  }

  /// The least distance in points between two axis labels at default text size.
  static let labelSpacing: Double = 18

  /// Heart rate in bpm, padded to whole tens; gridlines at the zone starts inside it.
  static func heartRate(_ spec: RunChartsSpec) -> RunChartScale {
    let values = spec.points.compactMap(\.hr)
    guard let lowest = values.min(), let highest = values.max() else {
      return RunChartScale(low: 100, high: 190, ticks: [])
    }
    let low = ((lowest - 8) / 10).rounded(.down) * 10
    let high = ((highest + 6) / 10).rounded(.up) * 10
    let zones = spec.zoneStarts.dropFirst().filter { $0 > low + 4 && $0 < high - 4 }
    let ticks = zones.isEmpty ? stride(from: (low / 20).rounded(.up) * 20, through: high, by: 20).map { $0 } : Array(zones)
    return RunChartScale(low: low, high: high, ticks: ticks)
  }

  /// Cadence in steps a minute, with gridlines every 10 inside the range.
  static func cadence(_ spec: RunChartsSpec) -> RunChartScale {
    let values = spec.points.compactMap(\.cad)
    guard let lowest = values.min(), let highest = values.max() else {
      return RunChartScale(low: 140, high: 190, ticks: [160, 180])
    }
    let low = lowest - 5
    let high = highest + 5
    let step: Double = high - low > 40 ? 20 : 10
    let ticks = stride(from: (low / step).rounded(.up) * step, through: high - 2, by: step).map { $0 }
    return RunChartScale(low: low, high: high, ticks: ticks)
  }

  /// Elevation fills the lower 36% of a plot: its scale runs above the highest point to leave the rest clear.
  static func elevation(_ spec: RunChartsSpec) -> RunChartElevation? {
    let values = spec.points.compactMap(\.el)
    guard let low = values.min(), let high = values.max() else { return nil }
    let span = max(high - low, 1)
    return RunChartElevation(scale: RunChartScale(low: low, high: low + span / 0.36, ticks: []), low: low, high: high)
  }

  /// The heart-rate zone, 1 to 5, that `bpm` falls in, or nil without zones.
  static func zone(_ spec: RunChartsSpec, bpm: Double) -> Int? {
    guard !spec.zoneStarts.isEmpty else { return nil }
    return (spec.zoneStarts.lastIndex { bpm >= $0 } ?? 0) + 1
  }

  /// The point nearest `x` along the run, or nil without points.
  static func nearest(_ spec: RunChartsSpec, x: Double) -> Int? {
    var best: Int?
    for (index, point) in spec.points.enumerated() {
      guard let current = best else {
        best = index
        continue
      }
      if abs(point.x - x) < abs(spec.points[current].x - x) { best = index }
    }
    return best
  }

  /// Whether moving from one point to another passes a whole kilometre (or minute) or a step's edge.
  static func crosses(_ spec: RunChartsSpec, from: Int?, to: Int?) -> Bool {
    guard let from, let to, from != to, spec.points.indices.contains(from), spec.points.indices.contains(to) else {
      return false
    }
    let a = min(spec.points[from].x, spec.points[to].x)
    let b = max(spec.points[from].x, spec.points[to].x)
    if a.rounded(.down) != b.rounded(.down) { return true }
    return spec.bands.contains { band in (a < band.from && band.from <= b) || (a < band.to && band.to <= b) }
  }
}
