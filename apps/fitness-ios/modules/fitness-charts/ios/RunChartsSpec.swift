import ExpoModulesCore
import UIKit

/// One moment of the run. Each measure is absent when Health recorded none near it.
struct RunChartPoint: Record {
  /// Kilometres, or minutes for a run without distance.
  @Field var x: Double = 0
  /// Moving seconds since the start.
  @Field var t: Double = 0
  /// Metres run, when the run has a distance.
  @Field var m: Double?
  /// Seconds a kilometre.
  @Field var pace: Double?
  @Field var hr: Double?
  @Field var el: Double?
  @Field var cad: Double?
}

/// A planned step's stretch of the run. Steps with a pace range shade the pace layer.
struct RunChartBand: Record {
  @Field var from: Double = 0
  @Field var to: Double = 0
  /// The range's fast and slow ends, in seconds a kilometre.
  @Field var fast: Double?
  @Field var slow: Double?
  /// Such as `Fast 2`, written above the band.
  @Field var label: String?
}

/// The charts' colours, from the app's theme tokens.
struct RunChartColors: Record {
  @Field var pace: UIColor?
  @Field var heartRate: UIColor?
  /// Zone 1 to zone 5.
  @Field var zones: [UIColor] = []
  @Field var elevation: UIColor?
  @Field var cadence: UIColor?
  @Field var grid: UIColor?
  /// The x axis's line and ticks.
  @Field var axis: UIColor?
  @Field var text: UIColor?
  @Field var muted: UIColor?
  @Field var cursor: UIColor?
  @Field var card: UIColor?
}

/// Every word the charts show or read aloud, from the shared copy.
struct RunChartText: Record {
  @Field var pace: String = ""
  @Field var heartRate: String = ""
  @Field var both: String = ""
  @Field var cadence: String = ""
  @Field var elevation: String = ""
  @Field var paceKey: String = ""
  @Field var heartRateKey: String = ""
  @Field var bothPaceKey: String = ""
  @Field var bothHeartRateKey: String = ""
  @Field var cadenceKey: String = ""
  /// Such as `Elevation 24–36 m`, written inside the layered chart.
  @Field var elevationRange: String = ""
  /// VoiceOver's hint for each chart.
  @Field var hint: String = ""
  /// VoiceOver summaries: the range and average of each measure.
  @Field var paceSummary: String = ""
  @Field var heartRateSummary: String = ""
  @Field var elevationSummary: String = ""
  @Field var cadenceSummary: String = ""
  /// The x axis's title, such as `Distance`.
  @Field var xTitle: String = ""
  /// The x axis's unit, as written after the last mark: `km`, or `min` for a run without distance.
  @Field var kilometres: String = "km"
  @Field var minutes: String = "min"
  /// How VoiceOver reads each measure at the selected moment, with `{value}` for the number,
  /// such as `{value} a kilometre`; the x position reads with `xValue`, such as `{value} km`.
  @Field var xValue: String = ""
  @Field var paceValue: String = ""
  @Field var heartRateValue: String = ""
  @Field var elevationValue: String = ""
  @Field var cadenceValue: String = ""
  /// The heart-rate zone at the selected moment, with `{value}` for its number: `zoneLabel`, such as
  /// `Z{value}`, shows beside the zone's dot, and VoiceOver reads `zoneValue`, such as `zone {value}`.
  @Field var zoneLabel: String = ""
  @Field var zoneValue: String = ""
}

/// Each chart's height in points, so JavaScript can size the view for the layout.
struct RunChartHeights: Record {
  @Field var pace: Double = 160
  @Field var heartRate: Double = 130
  @Field var both: Double = 210
  @Field var cadence: Double = 80
  @Field var header: Double = 20
  @Field var gap: Double = 16
  @Field var axis: Double = 22
  /// Room for the main axis on the left, and a margin on the right (wider for the overlaid layout's second axis).
  @Field var left: Double = 34
  @Field var right: Double = 8
  /// How much larger the chart text draws than its base size, for Larger Text.
  @Field var textScale: Double = 1
}

/// Everything JavaScript sends to draw the run's charts.
struct RunChartsSpec: Record {
  @Field var points: [RunChartPoint] = []
  @Field var bands: [RunChartBand] = []
  /// `distance` (x in km) or `time` (x in minutes).
  @Field var axis: String = "distance"
  @Field var end: Double = 1
  @Field var paceAverage: Double?
  @Field var heartRateAverage: Double?
  @Field var cadenceAverage: Double?
  /// The bpm each zone starts at; empty without an age, so heart rate takes one colour.
  @Field var zoneStarts: [Double] = []
  @Field var colors: RunChartColors = RunChartColors()
  @Field var text: RunChartText = RunChartText()
  @Field var heights: RunChartHeights = RunChartHeights()
}

/// Which charts show, and how heart rate sits against pace.
enum RunChartsMode: String, Enumerable {
  /// Pace first, heart rate below.
  case pace
  /// Heart rate first, pace below.
  case heartRate
  /// Heart rate as a line over the pace area, on one plot.
  case both
}
