import ExpoModulesCore

/// The run's pace, heart rate, elevation and cadence as layered Swift Charts with one shared scrubber.
public final class FitnessRunChartsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FitnessRunCharts")

    View(RunChartsView.self) {
      Events("onScrub")

      Prop("spec") { (view: RunChartsView, spec: RunChartsSpec) in
        view.update(spec)
      }

      Prop("mode") { (view: RunChartsView, mode: RunChartsMode) in
        view.update(mode)
      }

      Prop("selection") { (view: RunChartsView, request: SelectionRequest?) in
        if let request { view.request(request.index) }
      }

      OnViewDidUpdateProps { (view: RunChartsView) in
        view.propsUpdated()
      }
    }
  }
}
