import ExpoModulesCore
import Foundation
import UIKit
import UserNotifications

/// One finish reminder. `at` is milliseconds since 1970.
struct FinishAlertRecord: Record {
  @Field var at: Double = 0
  @Field var title: String = ""
  @Field var body: String = ""
}

/// The reminders to finish one workout, as JavaScript builds them.
struct FinishRemindersRecord: Record {
  @Field var owner: String = ""
  @Field var workoutId: String = ""
  @Field var day: String = ""
  /// The end time the Finish button saves, in milliseconds since 1970.
  @Field var endAt: Double?
  /// The Finish button's title. Without it the reminder has only Still training.
  @Field var finishLabel: String?
  @Field var alerts: [FinishAlertRecord] = []

  /// Changes whenever anything the reminders say or do changes.
  var key: String {
    let times = alerts.map { "\($0.at)|\($0.title)|\($0.body)" }
    return ([owner, workoutId, day, endAt.map { "\($0)" } ?? "", finishLabel ?? ""] + times).joined(separator: "\n")
  }
}

/// Reminders to finish a workout that looks forgotten: local notifications
/// with buttons, which iOS also shows on Apple Watch while the iPhone is locked.
enum FinishReminders {
  static let prefix = "build.bent.fitness.finish-reminder."
  private static let finishedIdentifier = "build.bent.fitness.workout-finished"
  private static let category = "build.bent.fitness.finish"
  private static let finishAction = "finish"
  private static let trainingAction = "training"

  static func isReminder(_ identifier: String) -> Bool { identifier.hasPrefix(prefix) }

  static func showsInApp(_ identifier: String) -> Bool {
    isReminder(identifier) || identifier == finishedIdentifier
  }

  /// Brings the reminders in line with these. Ones that already say the same
  /// stay, pending or shown, so opening the app never repeats a reminder.
  /// Returns "denied" and keeps none while notifications aren't allowed, and
  /// otherwise "scheduled". Throws when iOS refuses one.
  static func replace(_ reminders: FinishRemindersRecord) async throws -> String {
    let center = UNUserNotificationCenter.current()
    guard WorkoutReminders.allowed(await center.notificationSettings().authorizationStatus) else {
      await cancel()
      return "denied"
    }
    let key = reminders.key
    let pending = await center.pendingNotificationRequests().filter { isReminder($0.identifier) }
    let delivered = await center.deliveredNotifications().map(\.request).filter { isReminder($0.identifier) }
    let differs = { (request: UNNotificationRequest) in request.content.userInfo["key"] as? String != key }
    center.removePendingNotificationRequests(withIdentifiers: pending.filter(differs).map(\.identifier))
    center.removeDeliveredNotifications(withIdentifiers: delivered.filter(differs).map(\.identifier))
    let kept = Set((pending + delivered).filter { !differs($0) }.map(\.identifier))
    center.setNotificationCategories([buttons(finishLabel: reminders.finishLabel)])
    var info: [String: Any] = [
      "key": key, "owner": reminders.owner, "workoutId": reminders.workoutId, "day": reminders.day,
    ]
    info["endAt"] = reminders.endAt
    var failed = 0
    for (index, alert) in reminders.alerts.enumerated() where !kept.contains(prefix + "\(index)") {
      let interval = Date(timeIntervalSince1970: alert.at / 1000).timeIntervalSinceNow
      guard interval >= 1 else { continue }
      let content = UNMutableNotificationContent()
      content.title = alert.title
      content.body = alert.body
      content.sound = .default
      content.threadIdentifier = prefix
      content.categoryIdentifier = category
      content.userInfo = info
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
      do {
        try await center.add(UNNotificationRequest(identifier: prefix + "\(index)", content: content, trigger: trigger))
      } catch {
        failed += 1
      }
    }
    if failed > 0 { throw ReminderAddFailed(count: failed) }
    return "scheduled"
  }

  /// Removes pending and shown reminders. Pending ones go first; one that
  /// fires meanwhile is then among the delivered.
  static func cancel() async {
    let center = UNUserNotificationCenter.current()
    let pending = await center.pendingNotificationRequests().map(\.identifier).filter(isReminder)
    center.removePendingNotificationRequests(withIdentifiers: pending)
    let delivered = await center.deliveredNotifications().map(\.request.identifier).filter(isReminder)
    center.removeDeliveredNotifications(withIdentifiers: delivered + pending)
  }

  /// Returns whether notifications are allowed, so the app can say it itself when they aren't.
  static func showFinished(title: String, body: String) async throws -> Bool {
    let center = UNUserNotificationCenter.current()
    guard WorkoutReminders.allowed(await center.notificationSettings().authorizationStatus) else { return false }
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.sound = .default
    try await center.add(UNNotificationRequest(identifier: finishedIdentifier, content: content, trigger: nil))
    return true
  }

  /// Both buttons work without opening the app or unlocking the iPhone.
  private static func buttons(finishLabel: String?) -> UNNotificationCategory {
    var actions = [UNNotificationAction(identifier: trainingAction, title: "Still training", options: [])]
    if let finishLabel {
      actions.insert(UNNotificationAction(identifier: finishAction, title: finishLabel, options: []), at: 0)
    }
    return UNNotificationCategory(identifier: category, actions: actions, intentIdentifiers: [], options: [])
  }

  /// Handles a tap on a reminder or one of its buttons.
  static func received(_ action: String, info: [AnyHashable: Any]) {
    guard let owner = info["owner"] as? String, let workoutId = info["workoutId"] as? String,
      let day = info["day"] as? String
    else { return }
    switch action {
    case UNNotificationDefaultActionIdentifier:
      ReminderTaps.opened(ReminderTap(day: day, owner: owner, workoutId: workoutId))
    case finishAction, trainingAction:
      keepRunning()
      FinishAnswers.add(
        FinishAnswer(owner: owner, workoutId: workoutId, action: action, endAt: info["endAt"] as? Double))
    default:
      break
    }
  }

  /// Gives JavaScript time to start, save the answer and send it to Fitness
  /// when the button was pressed with the app in the background.
  private static func keepRunning() {
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        endTask()
        task = UIApplication.shared.beginBackgroundTask(withName: "Finish reminder") {
          MainActor.assumeIsolated { endTask() }
        }
        let started = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) {
          MainActor.assumeIsolated { if task == started { endTask() } }
        }
      }
    }
  }

  @MainActor private static var task = UIBackgroundTaskIdentifier.invalid

  @MainActor
  private static func endTask() {
    guard task != .invalid else { return }
    let ended = task
    task = .invalid
    UIApplication.shared.endBackgroundTask(ended)
  }
}

/// A button pressed on a finish reminder.
struct FinishAnswer: Codable {
  let owner: String
  let workoutId: String
  let action: String
  let endAt: Double?

  var json: [String: Any] {
    ["owner": owner, "workoutId": workoutId, "action": action, "endAt": endAt ?? NSNull()]
  }
}

/// The answers JavaScript hasn't taken. They are stored, so one given just
/// before iOS closes the app still counts when it next opens.
enum FinishAnswers {
  private static let storageKey = "build.bent.fitness.finishAnswers"
  private static let lock = NSLock()
  private static var listener: (() -> Void)?

  static func add(_ answer: FinishAnswer) {
    lock.lock()
    save(stored() + [answer])
    let current = listener
    lock.unlock()
    current?()
  }

  static func listen(_ next: (() -> Void)?) {
    lock.lock()
    defer { lock.unlock() }
    listener = next
  }

  static func take() -> [FinishAnswer] {
    lock.lock()
    defer { lock.unlock() }
    let answers = stored()
    if !answers.isEmpty { save([]) }
    return answers
  }

  private static func stored() -> [FinishAnswer] {
    guard let data = UserDefaults.standard.data(forKey: storageKey) else { return [] }
    return (try? JSONDecoder().decode([FinishAnswer].self, from: data)) ?? []
  }

  private static func save(_ answers: [FinishAnswer]) {
    if answers.isEmpty {
      UserDefaults.standard.removeObject(forKey: storageKey)
    } else {
      UserDefaults.standard.set(try? JSONEncoder().encode(answers), forKey: storageKey)
    }
  }
}
