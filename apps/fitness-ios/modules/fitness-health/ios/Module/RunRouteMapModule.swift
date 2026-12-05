import ExpoModulesCore

/// A run's route from Apple Health, drawn on this iPhone. The view reads the
/// route itself, so its coordinates never reach JavaScript.
public final class RunRouteMapModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FitnessHealthRunRoute")

    View(RunRouteMapView.self) {
      Events("onRoute")
      Prop("startedAt") { (view: RunRouteMapView, start: Double?) in view.setStart(start) }
      Prop("seconds") { (view: RunRouteMapView, seconds: Double?) in view.setSeconds(seconds) }
      Prop("metres") { (view: RunRouteMapView, metres: Double?) in view.setMetres(metres) }
      Prop("dark") { (view: RunRouteMapView, dark: Bool) in view.setDark(dark) }
      Prop("lineColor") { (view: RunRouteMapView, color: String?) in view.setColors(line: color, marker: nil) }
      Prop("markerColor") { (view: RunRouteMapView, color: String?) in view.setColors(line: nil, marker: color) }
      OnViewDidUpdateProps { (view: RunRouteMapView) in view.propsUpdated() }
    }
  }
}
