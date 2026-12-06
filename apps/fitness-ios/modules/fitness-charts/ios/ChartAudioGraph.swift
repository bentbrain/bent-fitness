import Accessibility
import Foundation

/// The audio graph for a line chart and how its values read aloud.
enum ChartAudioGraph {
  static func descriptor(_ spec: ChartSpec, _ audio: AudioGraph) -> AXChartDescriptor {
    let xs = spec.points.map(\.x)
    let xAxis = AXNumericDataAxisDescriptor(
      title: audio.xTitle, range: range(xs.min() ?? 0, xs.max() ?? 1), gridlinePositions: []
    ) { x($0, unit: audio.xUnit) }
    let yAxis = AXNumericDataAxisDescriptor(
      title: audio.yTitle, range: range(spec.yMin, spec.yMax), gridlinePositions: []
    ) { y($0, format: audio.yFormat, unit: audio.yUnit) }
    let series = AXDataSeriesDescriptor(
      name: audio.title, isContinuous: true, dataPoints: spec.points.map { AXDataPoint(x: $0.x, y: $0.y) })
    return AXChartDescriptor(
      title: audio.title, summary: audio.summary, xAxis: xAxis, yAxis: yAxis, additionalAxes: [], series: [series])
  }

  /// A range VoiceOver accepts, widened when every value is the same.
  static func range(_ low: Double, _ high: Double) -> ClosedRange<Double> {
    low < high ? low...high : (low - 1)...(low + 1)
  }

  static func x(_ value: Double, unit: String) -> String {
    unit == "km" ? String(format: "%.1f km", value) : "\(Int(value.rounded())) \(unit)"
  }

  static func y(_ value: Double, format: String, unit: String) -> String {
    guard format == "pace" else { return "\(Int(value.rounded())) \(unit)" }
    let seconds = Int((-value).rounded())
    return String(format: "%d:%02d a kilometre", seconds / 60, seconds % 60)
  }
}
