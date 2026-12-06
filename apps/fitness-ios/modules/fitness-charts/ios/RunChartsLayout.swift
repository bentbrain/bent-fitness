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

/// Elevation's scale, with the run's lowest and highest points for the small right-hand axis.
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
  /// target band and the average guide always show.
  static func pace(_ spec: RunChartsSpec) -> RunChartScale {
    let paces =
      spec.points.compactMap(\.pace) + spec.bands.compactMap(\.fast) + spec.bands.compactMap(\.slow)
      + (spec.paceAverage.map { [$0] } ?? [])
    guard let fastest = paces.min(), let slowest = paces.max() else {
      return RunChartScale(low: 240, high: 480, ticks: [300, 360, 420])
    }
    let pad = max(8, (slowest - fastest) * 0.06)
    let low = fastest - pad
    let high = slowest + pad
    let step: Double = high - low < 150 ? 30 : 60
    let ticks = stride(from: (low / step).rounded(.up) * step, through: high, by: step).map { $0 }
    return RunChartScale(low: low, high: high, ticks: ticks)
  }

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
