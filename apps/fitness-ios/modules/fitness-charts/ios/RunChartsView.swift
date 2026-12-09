import Accessibility
import ExpoModulesCore
import SwiftUI
import UIKit

/// One chart as VoiceOver sees it: its title, the selected moment or a summary, swipes up and down
/// to move through the run, and an audio graph.
final class RunChartElement: UIAccessibilityElement, AXChart {
  var accessibilityChartDescriptor: AXChartDescriptor?
  var onIncrement: () -> Void = {}
  var onDecrement: () -> Void = {}
  var value: () -> String = { "" }

  override var accessibilityValue: String? {
    get { value() }
    set {}
  }

  override func accessibilityIncrement() { onIncrement() }
  override func accessibilityDecrement() { onDecrement() }
}

/// Hosts the layered run charts and turns touches into one selection shared by every chart, as
/// `FitnessChartView` does: a tap selects the nearest moment and a second tap clears it; a long press,
/// or a sideways drag, follows the finger. A light haptic marks each kilometre and step edge the
/// scrubber crosses. A vertical drag scrolls the page.
final class RunChartsView: ExpoView, UIGestureRecognizerDelegate {
  private let model = RunChartsModel()
  private lazy var host = UIHostingController(rootView: RunChartsBody(model: model))
  private let tick = UIImpactFeedbackGenerator(style: .light)
  private let haptics = UISelectionFeedbackGenerator()
  private lazy var pan = UIPanGestureRecognizer(target: self, action: #selector(scrub(_:)))
  /// Sends `{ index }` when a touch or VoiceOver moves the selection; -1 means none.
  let onScrub = EventDispatcher()
  /// A selection JavaScript asked for, applied once all props are set.
  private var requested: Int?
  private var elements: [RunChartElement] = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = false
    host.safeAreaRegions = []
    host.view.backgroundColor = .clear
    host.view.isUserInteractionEnabled = false
    host.view.accessibilityElementsHidden = true
    addSubview(host.view)

    let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
    let press = UILongPressGestureRecognizer(target: self, action: #selector(scrub(_:)))
    press.minimumPressDuration = 0.25
    press.allowableMovement = 12
    pan.delegate = self
    for recognizer in [tap, press, pan] { addGestureRecognizer(recognizer) }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    host.view.frame = bounds
    rebuildElements()
  }

  func update(_ spec: RunChartsSpec) {
    model.spec = spec
    rebuildElements()
  }

  func update(_ mode: RunChartsMode) {
    model.mode = mode
    rebuildElements()
  }

  /// A selection JavaScript asked for; -1 clears it.
  func request(_ index: Int) {
    requested = index
  }

  /// Applies JavaScript's selection, then drops a selection the data no longer has.
  func propsUpdated() {
    if let index = requested {
      requested = nil
      model.selected = model.spec.points.indices.contains(index) ? index : nil
    }
    if let selected = model.selected, !model.spec.points.indices.contains(selected) {
      model.selected = nil
      onScrub(["index": -1])
    }
  }

  // MARK: Touch

  private func nearest(_ recognizer: UIGestureRecognizer) -> Int? {
    let spec = model.spec
    let location = recognizer.location(in: self).x
    let x = model.value(atX: location) ?? {
      let left = CGFloat(spec.heights.left)
      let width = max(1, bounds.width - left - CGFloat(spec.heights.right))
      return Double((location - left) / width) * spec.end
    }()
    return RunChartsLayout.nearest(spec, x: min(max(x, 0), spec.end))
  }

  private func select(_ index: Int?) {
    guard index != model.selected else { return }
    if RunChartsLayout.crosses(model.spec, from: model.selected, to: index) {
      tick.impactOccurred()
      tick.prepare()
    }
    model.selected = index
    onScrub(["index": index ?? -1])
  }

  @objc private func tapped(_ recognizer: UITapGestureRecognizer) {
    guard let index = nearest(recognizer) else { return }
    haptics.selectionChanged()
    select(index == model.selected ? nil : index)
  }

  @objc private func scrub(_ recognizer: UIGestureRecognizer) {
    switch recognizer.state {
    case .began:
      tick.prepare()
      if model.selected == nil { haptics.selectionChanged() }
      select(nearest(recognizer))
    case .changed:
      select(nearest(recognizer))
    default:
      break
    }
  }

  /// The sideways drag starts only when the finger moves more across than up or down.
  override func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
    guard recognizer === pan else { return super.gestureRecognizerShouldBegin(recognizer) }
    let velocity = pan.velocity(in: self)
    return abs(velocity.x) > abs(velocity.y)
  }

  /// A scroll view waits for the sideways drag to fail, so a vertical drag scrolls and a sideways one selects.
  func gestureRecognizer(
    _ recognizer: UIGestureRecognizer,
    shouldBeRequiredToFailBy other: UIGestureRecognizer
  ) -> Bool {
    recognizer === pan && other.view is UIScrollView && other is UIPanGestureRecognizer
  }

  // MARK: VoiceOver

  /// One element for each chart, framed on its plot and title.
  private func rebuildElements() {
    let spec = model.spec
    let panels = RunChartsLayout.panels(spec, mode: model.mode, width: bounds.width)
    elements = panels.map { panel in
      let element = RunChartElement(accessibilityContainer: self)
      element.accessibilityLabel = RunChartsSpeech.title(panel.kind, spec.text)
      element.accessibilityHint = spec.text.hint
      element.accessibilityTraits = .adjustable
      element.accessibilityFrameInContainerSpace = CGRect(
        x: 0, y: panel.plot.minY - CGFloat(spec.heights.header), width: bounds.width,
        height: panel.plot.height + CGFloat(spec.heights.header)
      )
      element.accessibilityChartDescriptor = RunChartsSpeech.descriptor(panel.kind, spec)
      element.value = { [weak self] in
        guard let self else { return "" }
        return RunChartsSpeech.value(panel.kind, self.model.spec, selected: self.model.selected)
      }
      element.onIncrement = { [weak self] in self?.step(1) }
      element.onDecrement = { [weak self] in self?.step(-1) }
      return element
    }
    accessibilityElements = elements
  }

  /// Moves the selection about a fiftieth of the run.
  private func step(_ direction: Int) {
    let count = model.spec.points.count
    guard count > 0 else { return }
    let stride = max(1, count / 50)
    guard let current = model.selected else { return select(direction > 0 ? 0 : count - 1) }
    select(min(count - 1, max(0, current + direction * stride)))
  }
}

/// What VoiceOver says for each chart, and its audio graph.
enum RunChartsSpeech {
  static func title(_ kind: RunChartPanel.Kind, _ text: RunChartText) -> String {
    switch kind {
    case .pace: return text.pace
    case .heartRate: return text.heartRate
    case .both: return text.both
    case .cadence: return text.cadence
    }
  }

  static func fill(_ template: String, _ value: String) -> String {
    template.isEmpty ? value : template.replacingOccurrences(of: "{value}", with: value)
  }

  static func pace(_ seconds: Double) -> String {
    let whole = Int(seconds.rounded())
    return String(format: "%d:%02d", whole / 60, whole % 60)
  }

  /// A distance-axis position in kilometres, to two places.
  static func x(_ value: Double, _ spec: RunChartsSpec) -> String {
    fill(spec.text.xValue, String(format: "%.2f", value))
  }

  /// The selected moment's values for one chart, with heart rate's zone after its bpm when there are
  /// zones, or the chart's summary with nothing selected.
  static func value(_ kind: RunChartPanel.Kind, _ spec: RunChartsSpec, selected: Int?) -> String {
    let text = spec.text
    guard let selected, spec.points.indices.contains(selected) else {
      let parts: [String]
      switch kind {
      case .pace: parts = [text.paceSummary, text.elevationSummary]
      case .heartRate: parts = [text.heartRateSummary, text.elevationSummary]
      case .both: parts = [text.paceSummary, text.heartRateSummary, text.elevationSummary]
      case .cadence: parts = [text.cadenceSummary]
      }
      return parts.filter { !$0.isEmpty }.joined(separator: ". ")
    }
    let point = spec.points[selected]
    let pace = point.pace.map { fill(text.paceValue, Self.pace($0)) }
    let heartRate = point.hr.map { fill(text.heartRateValue, "\(Int($0.rounded()))") }
    let zone = point.hr.flatMap { RunChartsLayout.zone(spec, bpm: $0) }.map { fill(text.zoneValue, "\($0)") }
    let elevation = point.el.map { fill(text.elevationValue, "\(Int($0.rounded()))") }
    let cadence = point.cad.map { fill(text.cadenceValue, "\(Int($0.rounded()))") }
    // Cadence alone gives the elevation that no other chart shows.
    let onlyCadence = !spec.points.contains { $0.pace != nil || $0.hr != nil }
    let values: [String?]
    switch kind {
    case .pace: values = [pace, elevation]
    case .heartRate: values = [heartRate, zone, elevation]
    case .both: values = [pace, heartRate, zone, elevation]
    case .cadence: values = [cadence, onlyCadence ? elevation : nil]
    }
    // Where on the run: the distance, then the moving time to the second; on a time
    // axis, the moving time, then any distance recorded there.
    let distance = point.m.map { String(format: "%.2f %@", $0 / 1000, text.kilometres) }
    let place =
      spec.axis == "distance" ? [x(point.x, spec), spokenTime(point.t)] : [spokenTime(point.t), distance]
    return (place + values).compactMap { $0 }.joined(separator: ", ")
  }

  /// Moving seconds as words, such as "15 minutes, 1 second".
  static func spokenTime(_ seconds: Double) -> String? {
    let formatter = DateComponentsFormatter()
    formatter.unitsStyle = .full
    formatter.allowedUnits = seconds >= 3600 ? [.hour, .minute, .second] : [.minute, .second]
    return formatter.string(from: seconds.rounded())
  }

  /// The chart's main measure as an audio graph; pace plays as minus seconds, so faster plays higher.
  static func descriptor(_ kind: RunChartPanel.Kind, _ spec: RunChartsSpec) -> AXChartDescriptor? {
    let text = spec.text
    let measure: (RunChartPoint) -> Double?
    let format: (Double) -> String
    let summary: String
    switch kind {
    case .pace, .both:
      measure = { $0.pace.map { -$0 } }
      format = { fill(text.paceValue, pace(-$0)) }
      summary = text.paceSummary
    case .heartRate:
      measure = \.hr
      format = { fill(text.heartRateValue, "\(Int($0.rounded()))") }
      summary = text.heartRateSummary
    case .cadence:
      measure = \.cad
      format = { fill(text.cadenceValue, "\(Int($0.rounded()))") }
      summary = text.cadenceSummary
    }
    // A time axis plays each point at its moving seconds and reads them to the second, such as
    // "15 minutes, 1 second", as the selected value does; a distance axis plays kilometres.
    let time = spec.axis != "distance"
    let values = spec.points.compactMap { point in measure(point).map { (x: time ? point.t : point.x, y: $0) } }
    guard let low = values.map(\.y).min(), let high = values.map(\.y).max() else { return nil }
    let points = values.map { AXDataPoint(x: $0.x, y: $0.y) }
    let title = title(kind, text)
    // The time axis ends at the last moment's seconds, so its end reads as that moment does.
    let end = time ? spec.points.last?.t ?? spec.end * 60 : spec.end
    let xAxis = AXNumericDataAxisDescriptor(
      title: text.xTitle, range: ChartAudioGraph.range(0, end), gridlinePositions: []
    ) { time ? fill(text.xValue, spokenTime($0) ?? pace($0)) : x($0, spec) }
    let yAxis = AXNumericDataAxisDescriptor(
      title: title, range: ChartAudioGraph.range(low, high), gridlinePositions: [], valueDescriptionProvider: format
    )
    let series = AXDataSeriesDescriptor(name: title, isContinuous: true, dataPoints: points)
    return AXChartDescriptor(
      title: title, summary: summary, xAxis: xAxis, yAxis: yAxis, additionalAxes: [], series: [series])
  }
}
