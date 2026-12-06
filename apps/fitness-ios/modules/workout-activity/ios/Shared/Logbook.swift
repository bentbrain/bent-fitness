import Foundation

/// A session's kind, which picks its colour (packages/fitness-contracts logbook `sessionKinds`).
/// Strength takes its routine's slot, A, B or C; runs are Run; anything else is Other.
public enum SessionKind: String, CaseIterable, Sendable {
  case a, b, c, run, other

  /// The kind the app wrote, or one read from the plan's type when the app
  /// left it out, as an older build does: a run is Run and anything else is
  /// Other. A rest day has no session, so no kind.
  public static func of(session: String?, planKind: String?) -> SessionKind? {
    if planKind == "rest" { return nil }
    if let session, let kind = SessionKind(rawValue: session) { return kind }
    return planKind == "run" ? .run : .other
  }
}

/// The status circle's states (packages/fitness-contracts logbook `planStates`).
/// Shape carries the state and colour repeats it.
public enum PlanState: String, CaseIterable, Sendable {
  case planned, inProgress, done, notRecorded, skipped, rest

  /// The colour token a state draws in.
  public enum Tone: Sendable { case muted, emphasis, done, missed }

  public var tone: Tone {
    switch self {
    case .planned, .skipped, .rest: return .muted
    case .inProgress: return .emphasis
    case .done: return .done
    case .notRecorded: return .missed
    }
  }

  /// The words the circle replaces, for VoiceOver.
  public var label: String {
    switch self {
    case .planned: return "Planned"
    case .inProgress: return "In progress"
    case .done: return "Done"
    case .notRecorded: return "Not recorded"
    case .skipped: return "Skipped"
    case .rest: return "Rest day"
    }
  }

  /// The label with the added modifier, such as "Added, done".
  public func label(added: Bool) -> String {
    added ? "Added, \(label.lowercased())" : label
  }

  /// A day's state as the Today widget snapshot writes it: "planned", "done",
  /// "inProgress", "rest" or "missed".
  public init(dayState: String) {
    switch dayState {
    case "done": self = .done
    case "inProgress": self = .inProgress
    case "rest": self = .rest
    case "missed": self = .notRecorded
    default: self = .planned
    }
  }

  /// A day's state from the expression the Watch snapshot names, which the
  /// app picks from the state alone (packages/fitness-contracts ket `dayKet`).
  public init(dayKet: String?) {
    switch dayKet {
    case "celebrate": self = .done
    case "focus": self = .inProgress
    case "rest": self = .rest
    case "default": self = .notRecorded
    default: self = .planned
    }
  }
}
