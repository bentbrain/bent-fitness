import Foundation

/// What the Today widget shows, as the app writes it (src/logic/widget.ts).
/// The app module and the widget extension both compile this file.
public struct TodaySnapshot: Codable, Equatable {
  /// The format version. The extension reads version 1.
  public var version: Int
  /// "signedIn", "settingUp" or "signedOut". Only a signed-in snapshot has days;
  /// "settingUp" means signed in with no plan chosen yet.
  public var status: String
  public var timezone: String?
  public var days: [Day]?

  public static let currentVersion = 1

  public struct Day: Codable, Equatable {
    /// The calendar day in the account timezone, such as 2026-11-28.
    public var day: String
    /// When the day starts and ends, in milliseconds since 1970.
    public var start: Double
    public var end: Double
    public var plan: Plan
    /// Each session on the day, as the Week list shows it; empty on a rest
    /// day. Snapshots from older builds leave it out; see `daySessions`.
    public var sessions: [Session]?
    public var food: Food
    public var links: Links

    public var startDate: Date { Date(timeIntervalSince1970: start / 1000) }
    public var endDate: Date { Date(timeIntervalSince1970: end / 1000) }

    /// The day's sessions, or for a snapshot without them, the plan as one
    /// session unless the day is a rest day.
    public var daySessions: [Session] {
      if let sessions { return sessions }
      guard let kind = plan.sessionKind else { return [] }
      return [Session(name: plan.title, detail: plan.detail, state: plan.planState.rawValue, session: kind.rawValue)]
    }

    /// The day's planned sessions, added ones included, which its progress
    /// counts as the Week rings do. A workout in progress that no planned
    /// session matches stays in `daySessions` but not here.
    public var plannedSessions: [Session] { daySessions.filter { $0.unplanned != true } }

    /// How many of the day's planned sessions are done.
    public var sessionsDone: Int { plannedSessions.filter { $0.planState == .done }.count }
  }

  /// A session on the day: its name, facts line, status circle and colour.
  public struct Session: Codable, Equatable {
    public var name: String
    /// The facts line, such as "about 45 min · 6 exercises" or "9.26 km · 46:07".
    public var detail: String?
    /// The status circle: "planned", "inProgress", "done", "notRecorded" or "skipped".
    public var state: String
    /// The session's colour: "a", "b", "c", "run" or "other".
    public var session: String
    /// True when the session was added to the day.
    public var added: Bool?
    /// True for a workout in progress that no planned session matches, such
    /// as a repeat of a done session.
    public var unplanned: Bool?

    public init(
      name: String, detail: String?, state: String, session: String, added: Bool? = nil, unplanned: Bool? = nil
    ) {
      self.name = name
      self.detail = detail
      self.state = state
      self.session = session
      self.added = added
      self.unplanned = unplanned
    }

    public var planState: PlanState { PlanState(rawValue: state) ?? .planned }
    public var sessionKind: SessionKind { SessionKind(rawValue: session) ?? .other }
  }

  public struct Plan: Codable, Equatable {
    /// "strength", "run" or "rest".
    public var kind: String
    public var title: String
    public var detail: String?
    /// "planned", "done", "inProgress", "rest" or "missed".
    public var state: String
    public var status: String
    /// Bounce's pose, stored under the original key in version 1 snapshots.
    public var pebble: String?
    /// The session's colour, "a", "b", "c", "run" or "other". Snapshots from
    /// older builds leave it out; see `sessionKind`.
    public var session: String?

    /// The session's colour, or none on a rest day.
    public var sessionKind: SessionKind? { SessionKind.of(session: session, planKind: kind) }
    /// The day's status circle.
    public var planState: PlanState { PlanState(dayState: state) }
  }

  public struct Food: Codable, Equatable {
    public var calories: Amount
    public var protein: Amount
    public var nutrients: [Amount]
  }

  public struct Amount: Codable, Equatable {
    public var label: String
    /// "kcal" or "g".
    public var unit: String
    public var value: Double
    public var target: Double?
    /// "default", "done" or "missed".
    public var tone: String
    /// How far the Food ring goes, where 1 is one lap. Older snapshots leave it out; see `ringRatio`.
    public var ratio: Double?

    /// How far the Food ring goes: the app's ratio, or the value over the target.
    public var ringRatio: Double {
      if let ratio { return max(ratio, 0) }
      guard let target, target > 0 else { return 0 }
      return max(value / target, 0)
    }

    /// How far the value is through its target, from 0 to 1, or nil without a target.
    public var progress: Double? {
      guard let target, target > 0 else { return nil }
      return min(max(value / target, 0), 1)
    }
  }

  public struct Links: Codable, Equatable {
    public var week: String
    public var food: String
  }

  public var signedIn: Bool { status == "signedIn" }
  public var settingUp: Bool { status == "settingUp" }
}

/// A nutrient the Food widget can show, in the order its rings draw.
public enum FoodNutrient: String, CaseIterable, Sendable {
  case calories, protein, carbs, fat, fibre
}

/// A nutrient and its amount on a day.
public struct FoodReading: Equatable {
  public var nutrient: FoodNutrient
  public var amount: TodaySnapshot.Amount
}

extension TodaySnapshot.Food {
  /// The `chosen` nutrients with a target, in ring order. Calories and protein
  /// always have one; the snapshot names the others by label.
  public func readings(_ chosen: Set<FoodNutrient>) -> [FoodReading] {
    FoodNutrient.allCases.filter(chosen.contains).compactMap { nutrient in
      let amount: TodaySnapshot.Amount? =
        switch nutrient {
        case .calories: calories
        case .protein: protein
        case .carbs, .fat, .fibre: nutrients.first { $0.label.lowercased() == nutrient.rawValue }
        }
      guard let amount, amount.target != nil else { return nil }
      return FoodReading(nutrient: nutrient, amount: amount)
    }
  }
}

/// The snapshot file in the App Group container that the app and the widget
/// extension share. The file is protected until first unlock, and its folder
/// is excluded from backups, as the app's other local data is.
public enum TodayStore {
  enum StoreError: Error {
    case noAppGroup
    case unreadable
    case notExcludedFromBackup
  }

  /// The App Group both Info.plists name.
  static var groupIdentifier: String? {
    Bundle.main.object(forInfoDictionaryKey: "FitnessAppGroup") as? String
  }

  static func file() throws -> URL {
    guard let group = groupIdentifier,
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { throw StoreError.noAppGroup }
    return container
      .appendingPathComponent("Library/Application Support/widget", isDirectory: true)
      .appendingPathComponent("today.json", isDirectory: false)
  }

  /// The snapshot the app last wrote, or nil when there is none or it can't be read.
  public static func read() -> TodaySnapshot? {
    guard let url = try? file(), let data = try? Data(contentsOf: url) else { return nil }
    return try? decode(data)
  }

  /// Decodes a snapshot of the version this build reads.
  public static func decode(_ data: Data) throws -> TodaySnapshot {
    let snapshot = try JSONDecoder().decode(TodaySnapshot.self, from: data)
    guard snapshot.version == TodaySnapshot.currentVersion else { throw StoreError.unreadable }
    return snapshot
  }

  /// Replaces the snapshot with `data`, after checking that the widget can read it.
  public static func write(_ data: Data) throws {
    _ = try decode(data)
    let url = try file()
    let directory = url.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try excludeFromBackup(directory)
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  /// Deletes the snapshot. A missing file is already deleted.
  public static func remove() throws {
    let url = try file()
    do {
      try FileManager.default.removeItem(at: url)
    } catch CocoaError.fileNoSuchFile {
      return
    }
  }

  /// Excludes a directory from backups and checks that it is.
  static func excludeFromBackup(_ directory: URL) throws {
    var url = directory
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
    let check = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
    guard check.isExcludedFromBackup == true else { throw StoreError.notExcludedFromBackup }
  }
}
